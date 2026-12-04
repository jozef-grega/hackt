"""Daily value of the portfolio (or of one instrument's position) against the money in it.

Same definitions as `holdings()`: value is the open quantity at the latest close on or before the day,
converted to EUR at that close's date; invested is the EUR cost (with fees) of the lots still open, FIFO.
"""
from bisect import bisect_right
from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.data.fx import GBP_ALIASES, FxMissing
from app.models import FxDaily, Instrument, PriceDaily, Trade
from app.portfolio.lots import EPS, build_lots


@dataclass
class HistoryPoint:
    date: date
    # None when a held instrument has no price yet that day, or an FX rate is missing.
    value_eur: float | None
    invested_eur: float | None


@dataclass
class History:
    points: list[HistoryPoint]
    realised_eur: float | None  # FIFO gains from sells, all years; None when an FX rate is missing


class _Fx:
    """EUR conversion from preloaded rates: the latest rate on or before the day, like `to_eur`."""

    def __init__(self, session: Session, currencies: set[str]):
        codes = {"GBP" if c in GBP_ALIASES else c for c in currencies} - {"EUR"}
        self.rates: dict[str, tuple[list[date], list[float]]] = {}
        for code in codes:
            rows = session.execute(select(FxDaily.date, FxDaily.eur_rate).where(FxDaily.currency == code)
                                   .order_by(FxDaily.date)).all()
            self.rates[code] = ([r.date for r in rows], [r.eur_rate for r in rows])

    def __call__(self, amount: float, currency: str, on: date) -> float:
        if currency == "EUR":
            return amount
        code = "GBP" if currency in GBP_ALIASES else currency
        dates, values = self.rates.get(code, ([], []))
        i = bisect_right(dates, on)
        if i == 0:
            raise FxMissing(code, on)
        return amount / values[i - 1]


def portfolio_history(session: Session, end: date, instrument_id: int | None = None) -> History:
    q = select(Trade).where(Trade.date <= end)
    if instrument_id is not None:
        q = q.where(Trade.instrument_id == instrument_id)
    trades = sorted(session.scalars(q), key=lambda t: (t.date, t.id))
    if not trades:
        return History(points=[], realised_eur=None)
    start = trades[0].date
    ids = {t.instrument_id for t in trades}
    insts = {i.id: i for i in session.scalars(select(Instrument).where(Instrument.id.in_(ids)))}
    minor = {i for i, inst in insts.items() if inst.quote_unit == "minor"}
    fx = _Fx(session, {inst.currency for inst in insts.values()} | {t.currency for t in trades})

    closes: dict[int, tuple[list[date], list[float]]] = {}
    days: set[date] = {t.date for t in trades}
    for iid in ids:
        rows = session.execute(select(PriceDaily.date, PriceDaily.close)
                               .where(PriceDaily.instrument_id == iid, PriceDaily.date <= end)
                               .order_by(PriceDaily.date)).all()
        closes[iid] = ([r.date for r in rows], [r.close for r in rows])
        days.update(d for d in closes[iid][0] if d >= start)

    try:
        realised: float | None = sum(g.gain_eur for g in build_lots(trades, fx, minor)[1])
    except FxMissing:
        realised = None

    points: list[HistoryPoint] = []
    applied = 0
    qty: dict[int, float] = {}
    invested: float | None = 0.0
    for day in sorted(days):
        if applied < len(trades) and trades[applied].date <= day:
            # The open lots only change on trade days: rebuild them then, from every trade so far.
            while applied < len(trades) and trades[applied].date <= day:
                applied += 1
            lots, _ = build_lots(trades[:applied], lambda a, c, on: 0.0, minor)
            qty = defaultdict(float)
            for lot in lots:
                qty[lot.instrument_id] += lot.qty_open
            try:
                invested = sum(lot.qty_open * lot.cost_per_unit_eur
                               for lot in build_lots(trades[:applied], fx, minor)[0])
            except FxMissing:
                invested = None
        value: float | None = 0.0
        for iid, q_open in qty.items():
            if q_open <= EPS:
                continue
            dates, values = closes[iid]
            i = bisect_right(dates, day)
            if i == 0:
                value = None
                break
            inst = insts[iid]
            price = values[i - 1] / 100.0 if iid in minor else values[i - 1]
            try:
                value += fx(q_open * price, inst.currency, dates[i - 1])
            except FxMissing:
                value = None
                break
        points.append(HistoryPoint(day, value, invested))
    return History(points=points, realised_eur=realised)
