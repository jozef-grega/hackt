"""Background worker: scheduled data refresh, signal evaluation and notifications.

Run with `python -m app.jobs.worker`. Env ADVISOR_SKIP_FIRST_RUN=1 skips the start-up network
work (first-run backfill and missed-update catch-up; seeding still happens), e.g. for offline smoke checks.
"""
import logging
import os
import time
from datetime import date, datetime, timedelta, timezone
from typing import Callable
from zoneinfo import ZoneInfo

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.analyst.base import NoopAnalyst
from app.data.fundamentals import refresh_fundamentals, yahoo_fundamentals
from app.data.fx import EcbFxSource, refresh_fx, to_eur
from app.data.prices import refresh_prices
from app.data.sources import StooqPriceSource, YahooPriceSource
from app.db import init_db
from app.models import Bucket, Instrument, PriceDaily, SignalEvent, SourceStatus, Trade
from app.notify.policy import build_channels, dispatch, send_deposit_reminder, send_weekly_digest
from app.portfolio.lots import _minor_ids, build_lots
from app.seed.loader import apply_risk_profile, seed_universe
from app.signals.backtest import backtest_summary, cached_backtest
from app.signals.detectors import REGISTRY
from app.signals.engine import evaluate_all, monitor_positions

log = logging.getLogger("advisor.worker")

TZ = ZoneInfo("Europe/Bratislava")
# Intraday window 15:30-22:00 local: the cron fires at :00/:30 for hours 15-22 and the job itself
# skips 15:00 and 22:30 (single trigger, window enforced in intraday_check).
INTRADAY_START = (15, 30)
INTRADAY_END = (22, 0)
DAILY_SLOT = (22, 30)  # Mon-Fri, see build_scheduler
BACKTEST_REFRESH_MINUTES = 10


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)  # naive UTC, matching models


def _record(session_factory: sessionmaker, name: str, error: str | None) -> None:
    with session_factory() as s:
        row = s.get(SourceStatus, name)
        if row is None:
            row = SourceStatus(source=name)
            s.add(row)
        if error is None:
            row.last_success = _utcnow()
        else:
            row.last_failure, row.last_error = _utcnow(), error[:500]
        s.commit()


def _step(session_factory: sessionmaker, name: str, fn: Callable[[Session], str | None]) -> None:
    """Run one job step in its own session. `fn` returns an error summary on partial failure;
    raised exceptions are caught. Outcome is stored as SourceStatus 'job:<name>'."""
    error = None
    try:
        with session_factory() as s:
            error = fn(s)
    except Exception as exc:
        log.exception("job step %s failed", name)
        error = f"{type(exc).__name__}: {exc}"
    if error:
        log.error("job step %s: %s", name, error)
    _record(session_factory, f"job:{name}", error)


def make_price_lookup(session: Session) -> Callable[[int], float | None]:
    """Latest close in raw listing units (pence for GBp listings), the units of a trade's
    target/stop. Callers normalise only where EUR values are computed."""
    def lookup(instrument_id: int) -> float | None:
        return session.scalar(select(PriceDaily.close).where(PriceDaily.instrument_id == instrument_id)
                              .order_by(PriceDaily.date.desc()).limit(1))
    return lookup


def _refresh_all_prices(session: Session, instruments: list[Instrument], sources, sleep, refresh) -> str | None:
    failed = []
    for inst in instruments:
        try:
            res = refresh(session, inst, sources, sleep=sleep)
            if res.error:
                failed.append(f"{inst.symbol}: {res.error}")
        except Exception as exc:
            log.exception("price refresh crashed for %s", inst.symbol)
            session.rollback()
            failed.append(f"{inst.symbol}: {exc}")
    if failed:
        return f"{len(failed)}/{len(instruments)} instruments failed; first: {failed[0]}"
    return None


def _signals_step(session_factory: sessionmaker, today: date, only_ids: set[int] | None) -> list[SignalEvent]:
    events: list[SignalEvent] = []

    def signals(s: Session) -> str | None:
        errors = []
        try:
            kw = {} if only_ids is None else {"only_instrument_ids": only_ids}
            events.extend(evaluate_all(s, today, analyst=NoopAnalyst(), **kw))
        except Exception as exc:
            log.exception("evaluate_all failed")
            s.rollback()
            errors.append(f"evaluate_all: {exc}")
        try:
            events.extend(monitor_positions(s, today, make_price_lookup(s)))
        except Exception as exc:
            log.exception("monitor_positions failed")
            s.rollback()
            errors.append(f"monitor_positions: {exc}")
        return "; ".join(errors) or None

    _step(session_factory, "signals", signals)
    return events


def _notify_step(session_factory: sessionmaker, events: list[SignalEvent], now: datetime) -> None:
    def notify(s: Session) -> None:
        dispatch(s, [s.merge(e, load=False) for e in events], build_channels(s), now)

    _step(session_factory, "notify", notify)


def daily_update(session_factory: sessionmaker, now: datetime, *, fx_source=None, price_sources=None,
                 fundamentals_fetcher=yahoo_fundamentals, fundamentals: bool | None = None,
                 sleep: Callable[[float], None] = time.sleep) -> None:
    """Full refresh: FX, prices, fundamentals (Mondays, or forced), signals, notifications.
    Every step is isolated; its outcome is stored as SourceStatus 'job:<step>'."""
    local = now.astimezone(TZ)
    today = local.date()
    fx_source = fx_source or EcbFxSource()
    price_sources = price_sources if price_sources is not None else [YahooPriceSource(), StooqPriceSource()]
    log.info("daily update starting for %s", today)

    def fx(s: Session) -> str | None:
        before = s.get(SourceStatus, fx_source.name)
        before_ok = before.last_success if before else None
        refresh_fx(s, fx_source)  # never raises; success is visible as a new last_success
        after = s.get(SourceStatus, fx_source.name)
        if after is None or after.last_success == before_ok:
            return (after.last_error if after else None) or "fx refresh failed"
        return None

    _step(session_factory, "fx", fx)

    def prices(s: Session) -> str | None:
        insts = list(s.scalars(select(Instrument).order_by(Instrument.id)))
        return _refresh_all_prices(s, insts, price_sources, sleep, refresh_prices)

    _step(session_factory, "prices", prices)

    if fundamentals if fundamentals is not None else local.weekday() == 0:
        def fund(s: Session) -> str | None:
            failed = []
            for inst in s.scalars(select(Instrument).order_by(Instrument.id)).all():
                try:
                    refresh_fundamentals(s, inst, fundamentals_fetcher)
                except Exception as exc:
                    s.rollback()
                    failed.append(f"{inst.symbol}: {exc}")
            return f"{len(failed)} instruments failed; first: {failed[0]}" if failed else None

        _step(session_factory, "fundamentals", fund)

    events = _signals_step(session_factory, today, None)
    _notify_step(session_factory, events, now)
    log.info("daily update finished: %d new events", len(events))


def _in_intraday_window(local: datetime) -> bool:
    return INTRADAY_START <= (local.hour, local.minute) <= INTRADAY_END


def _intraday_ids(session: Session, today: date) -> set[int]:
    ids = set(session.scalars(select(Instrument.id).where(Instrument.on_watchlist.is_(True))))
    trades = list(session.scalars(select(Trade).where(Trade.date <= today)))
    lots, _ = build_lots(trades, lambda a, c, on: to_eur(session, a, c, on), _minor_ids(session))
    ids |= {lot.instrument_id for lot in lots if lot.bucket_tag == "opportunity" and lot.qty_open > 0}
    return ids


def intraday_check(session_factory: sessionmaker, now: datetime, *, price_sources=None,
                   sleep: Callable[[float], None] = time.sleep, refresh=refresh_prices) -> None:
    """Refresh watchlist + open opportunity positions, then monitor and run detectors on them."""
    local = now.astimezone(TZ)
    if not _in_intraday_window(local):
        return
    today = local.date()
    price_sources = price_sources if price_sources is not None else [YahooPriceSource(), StooqPriceSource()]
    ids: set[int] = set()

    def prices(s: Session) -> str | None:
        ids.update(_intraday_ids(s, today))
        insts = list(s.scalars(select(Instrument).where(Instrument.id.in_(ids)).order_by(Instrument.id)))
        return _refresh_all_prices(s, insts, price_sources, sleep, refresh)

    # Own status name, so an intraday run never hides a missed daily update (see needs_catchup).
    _step(session_factory, "intraday_prices", prices)
    events = _signals_step(session_factory, today, set(ids))
    _notify_step(session_factory, events, now)


def morning_dispatch(session_factory: sessionmaker, now: datetime) -> None:
    """Send ideas held back overnight (quiet hours); dispatch picks up pending events itself."""
    _notify_step(session_factory, [], now)


def weekly_backtest(session_factory: sessionmaker) -> None:
    with session_factory() as s:
        for key in REGISTRY:
            try:
                backtest_summary(s, key, force=True)
            except Exception:
                s.rollback()
                log.exception("backtest recompute failed for %s", key)


def refresh_missing_backtests(session_factory: sessionmaker) -> None:
    """Compute backtests that have no cached result, e.g. after a detector-parameter change in
    Settings (PUT /settings deletes the cache). Runs every BACKTEST_REFRESH_MINUTES."""
    with session_factory() as s:
        for key in REGISTRY:
            if cached_backtest(s, key) is not None:
                continue
            try:
                backtest_summary(s, key, force=True)
            except Exception:
                s.rollback()
                log.exception("backtest compute failed for %s", key)


def weekly_digest(session_factory: sessionmaker, now: datetime) -> None:
    with session_factory() as s:
        send_weekly_digest(s, build_channels(s), now)


def deposit_reminder(session_factory: sessionmaker, now: datetime) -> None:
    with session_factory() as s:
        send_deposit_reminder(s, build_channels(s), now)


def _safe(fn: Callable, *args) -> None:
    try:
        fn(*args)
    except Exception:
        log.exception("scheduled job %s crashed", getattr(fn, "__name__", fn))


def _now() -> datetime:
    return datetime.now(TZ)


def build_scheduler(session_factory: sessionmaker) -> BackgroundScheduler:
    sched = BackgroundScheduler(timezone=TZ)

    def cron(**fields) -> CronTrigger:
        return CronTrigger(timezone=TZ, **fields)

    def add(job_id: str, fn: Callable, trigger, with_now: bool = True) -> None:
        def run() -> None:
            _safe(fn, session_factory, *((_now(),) if with_now else ()))

        sched.add_job(run, trigger, id=job_id, coalesce=True, max_instances=1, misfire_grace_time=3600)

    add("daily_update", daily_update, cron(day_of_week="mon-fri", hour=22, minute=30))
    add("intraday_check", intraday_check, cron(day_of_week="mon-fri", hour="15-22", minute="0,30"))
    add("weekly_backtest", weekly_backtest, cron(day_of_week="sun", hour=10, minute=0), with_now=False)
    add("weekly_digest", weekly_digest, cron(day_of_week="sun", hour=18, minute=0))
    add("deposit_reminder", deposit_reminder, cron(day=1, hour=9, minute=0))
    add("morning_dispatch", morning_dispatch, cron(hour=7, minute=35))
    add("backtest_refresh", refresh_missing_backtests,
        IntervalTrigger(minutes=BACKTEST_REFRESH_MINUTES, timezone=TZ), with_now=False)
    return sched


def ensure_seeded(session_factory: sessionmaker) -> bool:
    """Refresh the seeded universe on every start, so corrected tickers reach an existing database.

    On the first run (no buckets) also apply the balanced profile. True if this was the first run.
    """
    with session_factory() as s:
        first = s.scalar(select(Bucket.id).limit(1)) is None
        seed_universe(s)
        if first:
            apply_risk_profile(s, "balanced")
        s.commit()
        return first


def last_daily_slot(now: datetime) -> datetime:
    """The most recent scheduled daily_update time (Mon-Fri 22:30 local) at or before `now`."""
    local = now.astimezone(TZ)
    slot = local.replace(hour=DAILY_SLOT[0], minute=DAILY_SLOT[1], second=0, microsecond=0)
    if slot > local:
        slot -= timedelta(days=1)
    while slot.weekday() >= 5:
        slot -= timedelta(days=1)
    return slot


def needs_catchup(session: Session, now: datetime) -> bool:
    """True when the last successful daily price refresh is older than the last scheduled slot
    (the PC was off or asleep at 22:30)."""
    row = session.get(SourceStatus, "job:prices")
    if row is None or row.last_success is None:
        return True
    return row.last_success.replace(tzinfo=timezone.utc) < last_daily_slot(now)


def startup(session_factory: sessionmaker, now: datetime) -> str | None:
    """Work done once when the worker starts: first-run backfill, else a catch-up daily_update
    when a scheduled one was missed. Returns "first_run", "catch_up" or None."""
    first_run = ensure_seeded(session_factory)
    if os.environ.get("ADVISOR_SKIP_FIRST_RUN") == "1":
        return None  # offline smoke checks: no network work at start
    if first_run:
        log.info("first run: backfilling data")
        daily_update(session_factory, now, fundamentals=True)
        weekly_backtest(session_factory)  # recompute on the full history just backfilled
        return "first_run"
    with session_factory() as s:
        missed = needs_catchup(s, now)
    if missed:
        log.info("missed the scheduled daily update: catching up")
        daily_update(session_factory, now)
        return "catch_up"
    return None


def run_worker() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    session_factory = init_db()
    startup(session_factory, _now())
    sched = build_scheduler(session_factory)
    sched.start()
    log.info("worker started: %s", ", ".join(j.id for j in sched.get_jobs()))
    try:
        while True:
            time.sleep(1)
    except (KeyboardInterrupt, SystemExit):
        log.info("worker stopping")
    finally:
        sched.shutdown(wait=False)


if __name__ == "__main__":
    run_worker()
