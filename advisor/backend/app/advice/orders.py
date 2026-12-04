"""Turn an idea into an order you could place on XTB: how much, roughly how many units, stop and target.

Sizing is deliberately cautious: a short-term buy is the hypothetical position size from Settings, but
never more than the room left under the opportunity cap, and none at all before there is a long-term
portfolio to take it from.
"""
from dataclasses import dataclass
from datetime import date

from sqlalchemy.orm import Session

from app.api.routes_settings import effective_settings
from app.data.fx import FxMissing, to_eur
from app.models import Instrument, SignalEvent
from app.portfolio.lots import Holding, holdings

BUY_DETECTORS = {"quality_dip", "trend_breakout", "oversold_quality", "valuation_low"}
SELL_DETECTORS = {"position_target_hit", "position_stop_hit"}
ROUND_EUR = 10


@dataclass
class PortfolioRoom:
    value_eur: float
    opportunity_eur: float
    cap_pct: float
    position_eur: float
    min_order_eur: float
    held: dict[int, Holding]

    @property
    def room_eur(self) -> float:
        return max(0.0, self.value_eur * self.cap_pct / 100 - self.opportunity_eur)


def portfolio_room(session: Session, today: date) -> PortfolioRoom:
    held = holdings(session, today)
    value = sum(h.value_eur for h in held if h.value_eur is not None)
    opp = 0.0
    for h in held:
        if h.value_eur is not None and h.qty > 0:
            opp += h.value_eur * sum(lot.qty_open for lot in h.lots if lot.bucket_tag == "opportunity") / h.qty
    s = effective_settings(session)
    return PortfolioRoom(value_eur=value, opportunity_eur=opp, cap_pct=float(s["opportunity_cap_pct"]),
                         position_eur=float(s["alert_position_eur"]), min_order_eur=float(s["min_order_eur"]),
                         held={h.instrument.id: h for h in held})


def _num(v: object) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _pct(level: float | None, price: float) -> float | None:
    return None if level is None or not price else (level / price - 1) * 100


def _fmt(v: float, digits: int = 2) -> str:
    return f"{v:,.{digits}f}".replace(",", " ").replace(".", ",")


def order_for(session: Session, event: SignalEvent, room: PortfolioRoom) -> dict | None:
    """The order an idea suggests, or None for ideas that aren't a trade (drift, tax-free soon)."""
    if event.instrument_id is None or event.detector not in BUY_DETECTORS | SELL_DETECTORS:
        return None
    inst = session.get(Instrument, event.instrument_id)
    p = event.payload or {}
    metrics = p.get("metrics") if isinstance(p.get("metrics"), dict) else {}
    price = _num(metrics.get("price")) or _num(p.get("price"))
    if inst is None or not price:
        return None
    unit = price / 100 if inst.quote_unit == "minor" else price  # per unit, in the currency's major unit

    if event.detector in SELL_DETECTORS:
        h = room.held.get(inst.id)
        qty = sum(lot.qty_open for lot in h.lots if lot.bucket_tag == "opportunity") if h else 0.0
        if qty <= 0:
            return None
        text = f"Sell {_fmt(qty, 4).rstrip('0').rstrip(',')} units of {inst.symbol} (your short-term lots)"
        return {"side": "sell", "symbol": inst.symbol, "amount_eur": None, "units": qty, "price": price,
                "currency": inst.currency, "stop": None, "stop_pct": None, "target": None, "target_pct": None,
                "text": text, "note": None}

    stop = _num(p.get("stop"))
    target = _num(p.get("exit_target"))
    note = None
    if room.value_eur <= 0:
        amount = None
        note = ("Short-term buys come out of an existing portfolio (up to "
                f"{room.cap_pct:g} % of it). Build your long-term holdings with deposits first.")
    else:
        amount = min(room.position_eur, room.room_eur)
        amount = float(int(amount // ROUND_EUR) * ROUND_EUR)
        if amount < room.min_order_eur:
            amount = None
            note = (f"Your short-term positions already use your {room.cap_pct:g} % limit. "
                    "Sell one first, or raise the limit in Settings.")
        elif amount < room.position_eur:
            note = f"Sized to stay within your {room.cap_pct:g} % limit for short-term positions."
    units = None
    if amount is not None:
        try:
            units = amount / to_eur(session, unit, inst.currency, date.today())
        except FxMissing:
            units = None
    parts = []
    if amount is not None:
        parts.append(f"Buy {_fmt(amount, 0)} € of {inst.symbol}")
        if units is not None:
            parts[-1] += f" (about {_fmt(units, 2)} units at {_fmt(price)} {inst.currency})"
    else:
        parts.append(f"Buy {inst.symbol} at about {_fmt(price)} {inst.currency}")
    if stop is not None:
        parts.append(f"stop loss {_fmt(stop)} ({_fmt(_pct(stop, price), 1)} %)")
    if target is not None:
        parts.append(f"take profit {_fmt(target)} (+{_fmt(_pct(target, price), 1)} %)")
    return {"side": "buy", "symbol": inst.symbol, "amount_eur": amount, "units": units, "price": price,
            "currency": inst.currency, "stop": stop, "stop_pct": _pct(stop, price), "target": target,
            "target_pct": _pct(target, price), "text": ", ".join(parts), "note": note}
