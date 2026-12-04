"""Signal engine: runs detectors over the universe and monitors open opportunity lots."""
import logging
from dataclasses import asdict
from datetime import date, timedelta
from typing import Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analyst.base import Analyst, NoopAnalyst
from app.data.fundamentals import pe_history
from app.data.fx import FxMissing, normalise_quote, to_eur
from app.data.prices import last_price_date
from app.db import get_setting
from app.models import FundamentalSnapshot, Instrument, SignalEvent, Trade
from app.portfolio.lots import _minor_ids, build_lots, holdings, tax_free_date
from app.portfolio.splitter import core_value_by_bucket
from app.portfolio.tax import TaxParams, estimate_sale_tax, year_summary
from app.signals.backtest import _load_prices, _to_json, backtest_summary
from app.signals.base import InstrumentContext, SignalResult
from app.signals.detectors import REGISTRY, BucketDrift, allocation_drift, tax_free_milestone
from app.signals.params import detector_params

log = logging.getLogger(__name__)

# "Within 5 trading days" is approximated as 7 calendar days.
FRESH_DAYS = 7
TAX_FREE_NOTE_DAYS = 60
TARGET_SCORE = 90.0
STOP_SCORE = 95.0


def _recent_event(session: Session, detector: str, today: date, match: Callable[[SignalEvent], bool]) -> bool:
    cooldown = int(get_setting(session, "alert_cooldown_days"))
    rows = session.scalars(
        select(SignalEvent).where(SignalEvent.detector == detector,
                                  SignalEvent.date > today - timedelta(days=cooldown))
    )
    return any(match(e) for e in rows)


def _after_tax(session: Session, result: SignalResult, today: date, tax_params: TaxParams) -> float | None:
    """Hypothetical position bought now and sold at exit_target (short-term tax)."""
    price = result.metrics.get("price")
    if result.exit_target is None or not price:
        return None
    position = float(get_setting(session, "alert_position_eur"))
    # Entry and exit are in the same listing currency, so the EUR gain is position * price ratio.
    gain = position * (result.exit_target / price - 1.0)
    ytd = year_summary(session, today.year).short_term_gains_eur
    tax = estimate_sale_tax(gain, today, today, ytd, tax_params.other_income_eur, tax_params)
    return round(gain - tax.tax_eur, 2)


def _persist(session: Session, result: SignalResult, today: date, extra: dict) -> SignalEvent:
    payload = {**asdict(result), **extra}
    event = SignalEvent(detector=result.detector, instrument_id=result.instrument_id, date=today,
                        score=result.score, payload=payload, status="new")
    session.add(event)
    session.flush()
    return event


def _context(session: Session, inst: Instrument, today: date, params: dict) -> InstrumentContext | None:
    prices = _load_prices(session, inst.id)
    prices = prices[prices.index <= today]
    if prices.empty:
        return None
    snap = session.scalars(
        select(FundamentalSnapshot).where(FundamentalSnapshot.instrument_id == inst.id,
                                          FundamentalSnapshot.as_of <= today)
        .order_by(FundamentalSnapshot.as_of.desc()).limit(1)
    ).first()
    return InstrumentContext(inst, prices, dict(snap.metrics) if snap and snap.metrics else None,
                             pe_history(session, inst.id, today), params)


def _drift_inputs(session: Session, today: date) -> list[BucketDrift]:
    buckets, _members, core_value, _notes = core_value_by_bucket(session, today)
    total = sum(core_value.values())
    if total <= 0:
        return []
    return [BucketDrift(b.key, b.name, b.target_pct, core_value[b.id] / total * 100) for b in buckets]


def evaluate_all(session: Session, today: date, analyst: Analyst | None = None,
                 only_instrument_ids: set[int] | None = None) -> list[SignalEvent]:
    """Run detectors. With `only_instrument_ids` (intraday), restrict to those instruments and
    skip the portfolio-level detectors (tax-free milestone, allocation drift)."""
    analyst = analyst or NoopAnalyst()
    tax_params = TaxParams.from_settings(session)
    params = detector_params(session)
    new: list[SignalEvent] = []
    backtests: dict[str, dict] = {}

    instruments = session.scalars(select(Instrument).where(Instrument.xtb_available.is_(True))
                                  .order_by(Instrument.id)).all()
    for inst in instruments:
        if only_instrument_ids is not None and inst.id not in only_instrument_ids:
            continue
        last = last_price_date(session, inst.id)
        if last is None or last < today - timedelta(days=FRESH_DAYS):
            continue
        ctx = _context(session, inst, today, params)
        if ctx is None:
            continue
        for key, detector in REGISTRY.items():
            try:
                result = detector.evaluate(ctx)
                if result is None:
                    continue
                if _recent_event(session, key, today, lambda e, i=inst.id: e.instrument_id == i):
                    continue
                if key not in backtests:
                    backtests[key] = _to_json(backtest_summary(session, key, params=params))
                try:
                    after_tax = _after_tax(session, result, today, tax_params)
                except FxMissing:  # year-to-date gains need FX; keep the signal without the estimate
                    log.warning("after-tax estimate skipped for %s: missing FX rate", inst.symbol)
                    after_tax = None
                extra = {"after_tax_eur": after_tax, "backtest": backtests[key]}
                new.append(_persist(session, result, today, extra))
            except Exception:
                log.exception("detector %s failed for %s", key, inst.symbol)

    try:
        if only_instrument_ids is not None:
            portfolio_results, drift = [], []
        else:
            portfolio_results = tax_free_milestone(holdings(session, today), today, params)
            drift = allocation_drift(_drift_inputs(session, today), params)
    except Exception:
        log.exception("portfolio detectors failed")
        portfolio_results, drift = [], []
    for r in portfolio_results:
        if _recent_event(session, r.detector, today, lambda e, i=r.instrument_id: e.instrument_id == i):
            continue
        new.append(_persist(session, r, today, {"after_tax_eur": None}))
    for r in drift:
        bucket_key = r.metrics["bucket"]
        if _recent_event(session, r.detector, today,
                         lambda e, k=bucket_key: (e.payload or {}).get("bucket_key") == k):
            continue
        new.append(_persist(session, r, today, {"after_tax_eur": None, "bucket_key": bucket_key}))
    for event in new:
        try:
            note = analyst.analyse(event)
        except Exception:
            log.exception("analyst failed for event %s", event.id)
            continue
        if note is not None:
            event.payload = {**event.payload, "analyst_note": note}  # reassign so the JSON change is tracked
    session.commit()
    return new


def monitor_positions(
    session: Session, today: date, price_lookup: Callable[[int], float | None]
) -> list[SignalEvent]:
    """Target/stop alerts for open opportunity lots. Core lots never alert.
    `price_lookup` returns raw listing units (pence for GBp), as target/stop are entered."""
    trades = list(session.scalars(select(Trade).where(Trade.date <= today)))
    watched = {t.id: t for t in trades
               if t.side == "buy" and t.bucket_tag == "opportunity"
               and (t.target_price is not None or t.stop_price is not None)}
    lots, _ = build_lots(trades, lambda a, c, on: to_eur(session, a, c, on), _minor_ids(session))
    tax_params = TaxParams.from_settings(session)
    ytd = year_summary(session, today.year).short_term_gains_eur
    new: list[SignalEvent] = []
    for lot in lots:
        trade = watched.get(lot.trade_id)
        if trade is None or lot.bucket_tag != "opportunity":
            continue
        try:
            price = price_lookup(lot.instrument_id)
            if price is None:
                continue
            if trade.stop_price is not None and price <= trade.stop_price:
                detector, score, label, level = "position_stop_hit", STOP_SCORE, "stop", trade.stop_price
            elif trade.target_price is not None and price >= trade.target_price:
                detector, score, label, level = "position_target_hit", TARGET_SCORE, "target", trade.target_price
            else:
                continue
            if _recent_event(session, detector, today,
                             lambda e, t=trade.id: (e.payload or {}).get("trade_id") == t):
                continue
            inst = session.get(Instrument, lot.instrument_id)
            value_eur = to_eur(session, lot.qty_open * normalise_quote(price, inst), inst.currency, today)
            gain = value_eur - lot.qty_open * lot.cost_per_unit_eur
            tax = estimate_sale_tax(gain, lot.buy_date, today, ytd, tax_params.other_income_eur, tax_params)
            days = max(0, (tax_free_date(lot.buy_date) - today).days)
            unit = inst.currency  # listing units, e.g. GBp (pence) for a minor-unit listing
            reasons = [f"{inst.symbol} reached its {label} price: {price:.2f} {unit} against {level:.2f} {unit}."]
            if 0 < days <= TAX_FREE_NOTE_DAYS:
                reasons.append(f"Tax-free in {days} days — selling now would cost ~€{tax.tax_eur:.0f} in tax")
            result = SignalResult(detector, lot.instrument_id, score, reasons,
                                  {"price": price}, trade.target_price, trade.stop_price, False)
            extra = {"trade_id": trade.id, "buy_date": lot.buy_date.isoformat(), "price": price,
                     "price_unit": unit,
                     "target_price": trade.target_price, "stop_price": trade.stop_price,
                     "estimated_tax_eur": tax.tax_eur, "days_to_tax_free": days,
                     "unrealised_gain_eur": gain, "after_tax_eur": None}
            new.append(_persist(session, result, today, extra))
        except Exception:
            log.exception("position monitor failed for trade %s", lot.trade_id)
    session.commit()
    return new


OPEN_STATUSES = ("new", "seen")


def rescore_open_ideas(session: Session, today: date) -> tuple[int, int]:
    """Re-run each open buy idea's detector after the rules changed, keeping the idea itself (its id,
    date, status and notification history). An idea that no longer qualifies is dismissed, with the
    reason in its payload. Returns (rescored, dismissed)."""
    params = detector_params(session)
    tax_params = TaxParams.from_settings(session)
    rescored = dismissed = 0
    events = session.scalars(select(SignalEvent).where(
        SignalEvent.detector.in_(list(REGISTRY)), SignalEvent.status.in_(OPEN_STATUSES)))
    for event in events:
        inst = session.get(Instrument, event.instrument_id) if event.instrument_id else None
        ctx = _context(session, inst, event.date, params) if inst else None
        result = REGISTRY[event.detector].evaluate(ctx) if ctx else None
        payload = dict(event.payload or {})
        if result is None:
            event.status = "dismissed"
            payload["retired"] = "No longer counts as an idea under the updated rules."
            dismissed += 1
        else:
            try:
                after_tax = _after_tax(session, result, event.date, tax_params)
            except FxMissing:
                after_tax = None
            payload.update(asdict(result), after_tax_eur=after_tax)
            event.score = result.score
            rescored += 1
        event.payload = payload
    session.commit()
    return rescored, dismissed
