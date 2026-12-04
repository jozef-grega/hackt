from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Callable, Literal

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.data.fx import FxMissing, normalise_quote, to_eur
from app.models import Instrument, PriceDaily, Trade

EPS = 1e-9
FxFunc = Callable[[float, str, date], float]


class OversellError(Exception):
    """A sell exceeds the open quantity."""


class TradeIn(BaseModel):
    date: date
    instrument_id: int
    side: Literal["buy", "sell"]
    qty: float = Field(gt=0)
    price: float = Field(ge=0)
    fees: float = Field(default=0.0, ge=0)
    fx_fee_eur: float = Field(default=0.0, ge=0)
    currency: str
    bucket_tag: Literal["core", "opportunity"] = "core"
    signal_event_id: int | None = None
    target_price: float | None = None
    stop_price: float | None = None
    note: str | None = None


@dataclass
class Lot:
    instrument_id: int
    buy_date: date
    qty_open: float
    cost_per_unit_eur: float | None  # None only in holdings() when an FX rate for the cost is missing
    bucket_tag: str
    trade_id: int | None


@dataclass
class RealisedGain:
    sell_trade_id: int | None
    buy_date: date
    sell_date: date
    qty: float
    gain_eur: float
    held_days: int


@dataclass
class Holding:
    instrument: Instrument
    qty: float
    cost_eur: float | None  # None: an FX rate for a buy is missing (see notes)
    value_eur: float | None
    unrealised_eur: float | None
    bucket_tag: str
    lots: list[Lot] = field(default_factory=list)
    next_tax_free_date: date | None = None
    days_to_tax_free: int | None = None
    notes: list[str] = field(default_factory=list)


def tax_free_date(buy_date: date) -> date:
    """First day a lot is held strictly more than one year."""
    try:
        anchor = buy_date.replace(year=buy_date.year + 1)
    except ValueError:  # Feb 29
        anchor = date(buy_date.year + 1, 3, 1)
    return anchor + timedelta(days=1)


def build_lots(
    trades: list[Trade], fx: FxFunc, minor_ids: set[int] | None = None
) -> tuple[list[Lot], list[RealisedGain]]:
    """FIFO matching. Prices of instruments in `minor_ids` are in minor units (/100)."""
    minor_ids = minor_ids or set()
    open_lots: dict[int, list[Lot]] = defaultdict(list)
    gains: list[RealisedGain] = []
    for t in sorted(trades, key=lambda t: (t.date, t.id if t.id is not None else float("inf"))):
        if t.side not in ("buy", "sell"):
            raise ValueError(f"invalid side {t.side!r}")
        if t.qty <= 0:
            raise ValueError(f"qty must be positive, got {t.qty}")
        price = t.price / 100.0 if t.instrument_id in minor_ids else t.price
        # Fees are always in MAJOR units of the trade currency (pounds for a GBp/GBX listing), so they are
        # not divided by 100 like the price; to_eur converts GBp/GBX amounts at the GBP rate.
        # The conversion fee is charged in EUR already, so it is added after converting.
        fx_fee = t.fx_fee_eur or 0.0
        if t.side == "buy":
            cost = fx(t.qty * price + t.fees, t.currency, t.date) + fx_fee
            open_lots[t.instrument_id].append(
                Lot(t.instrument_id, t.date, t.qty, cost / t.qty, t.bucket_tag, t.id)
            )
            continue
        lots = open_lots[t.instrument_id]
        remaining = t.qty
        while remaining > EPS:
            if not lots:
                raise OversellError(f"sell of {t.qty} exceeds open quantity (instrument {t.instrument_id})")
            lot = lots[0]
            take = min(lot.qty_open, remaining)
            proceeds = fx(take * price - t.fees * take / t.qty, t.currency, t.date) - fx_fee * take / t.qty
            gains.append(RealisedGain(
                t.id, lot.buy_date, t.date, take,
                proceeds - take * lot.cost_per_unit_eur, (t.date - lot.buy_date).days,
            ))
            lot.qty_open -= take
            remaining -= take
            if lot.qty_open <= EPS:
                lots.pop(0)
    out = [lot for lots in open_lots.values() for lot in lots if lot.qty_open > EPS]
    return out, gains


def _minor_ids(session: Session) -> set[int]:
    return set(session.scalars(select(Instrument.id).where(Instrument.quote_unit == "minor")))


def _instrument_lots(trades: list[Trade], fx: FxFunc, minor_ids: set[int]) -> tuple[list[Lot], str | None]:
    """Open lots of one instrument. A missing FX rate degrades to quantity-only lots
    (cost None) plus a note, instead of failing the whole portfolio."""
    try:
        return build_lots(trades, fx, minor_ids)[0], None
    except FxMissing as exc:
        lots, _ = build_lots(trades, lambda amount, currency, on: 0.0, minor_ids)
        for lot in lots:
            lot.cost_per_unit_eur = None
        return lots, exc.note


def holdings(session: Session, as_of: date) -> list[Holding]:
    trades = list(session.scalars(select(Trade).where(Trade.date <= as_of)))
    by_trade_inst: dict[int, list[Trade]] = defaultdict(list)
    for t in trades:
        by_trade_inst[t.instrument_id].append(t)
    minor = _minor_ids(session)

    def fx(amount: float, currency: str, on: date) -> float:
        return to_eur(session, amount, currency, on)

    result: list[Holding] = []
    for inst_id, inst_trades in by_trade_inst.items():
        ilots, cost_note = _instrument_lots(inst_trades, fx, minor)
        if not ilots:
            continue
        notes = [cost_note] if cost_note else []
        inst = session.get(Instrument, inst_id)
        ilots.sort(key=lambda lot: lot.buy_date)
        qty = sum(lot.qty_open for lot in ilots)
        cost = None if cost_note else sum(lot.qty_open * lot.cost_per_unit_eur for lot in ilots)
        price_row = session.execute(
            select(PriceDaily.close, PriceDaily.date)
            .where(PriceDaily.instrument_id == inst_id, PriceDaily.date <= as_of)
            .order_by(PriceDaily.date.desc())
            .limit(1)
        ).first()
        value = None
        if price_row is not None:
            try:
                value = to_eur(session, qty * normalise_quote(price_row.close, inst), inst.currency,
                               price_row.date)
            except FxMissing as exc:
                notes.append(exc.note)
        if cost_note:
            value = None  # value without a cost would show a misleading gain; both unknown
        tags = {lot.bucket_tag for lot in ilots}
        pending = [d for d in (tax_free_date(lot.buy_date) for lot in ilots) if d > as_of]
        nxt = min(pending) if pending else None
        result.append(Holding(
            instrument=inst, qty=qty, cost_eur=cost, value_eur=value,
            unrealised_eur=None if value is None or cost is None else value - cost,
            bucket_tag=tags.pop() if len(tags) == 1 else "mixed",
            lots=ilots, next_tax_free_date=nxt,
            days_to_tax_free=None if nxt is None else (nxt - as_of).days,
            notes=list(dict.fromkeys(notes)),
        ))
    return result


def add_trade(session: Session, payload: TradeIn) -> Trade:
    trade = Trade(**payload.model_dump())
    existing = list(session.scalars(select(Trade).where(Trade.instrument_id == payload.instrument_id)))
    # Quantity-only validation, so FX is a no-op here.
    build_lots([*existing, trade], lambda amount, currency, on: amount)
    session.add(trade)
    session.commit()
    return trade


def delete_trade(session: Session, trade_id: int) -> bool:
    """Delete a trade unless that would orphan a later sell (raises OversellError, trade kept).
    Returns False when the trade does not exist."""
    trade = session.get(Trade, trade_id)
    if trade is None:
        return False
    remaining = list(session.scalars(
        select(Trade).where(Trade.instrument_id == trade.instrument_id, Trade.id != trade_id)))
    build_lots(remaining, lambda amount, currency, on: amount)  # quantity-only; FX is a no-op
    session.delete(trade)
    session.commit()
    return True
