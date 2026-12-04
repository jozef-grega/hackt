import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import pandas as pd
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.data.sources import PriceSource, SourceError
from app.models import Instrument, PriceDaily, SourceStatus

ATTEMPTS = 2
BACKOFF_SECONDS = 2.0
OVERLAP_DAYS = 10  # re-fetch recent days so adj_close restatements are picked up
STALE_DAYS = 7  # a last price older than this is flagged stale
RESTATE_TOLERANCE = 0.005  # overlap rows differing by more than 0.5 % mean the history was restated


@dataclass
class RefreshResult:
    rows_added: int
    source_used: str | None
    error: str | None


def last_price_date(session: Session, instrument_id: int) -> date | None:
    return session.scalar(
        select(func.max(PriceDaily.date)).where(PriceDaily.instrument_id == instrument_id)
    )


def is_stale(last: date | None, today: date) -> bool:
    return last is None or last < today - timedelta(days=STALE_DAYS)


def _status(session: Session, source: str) -> SourceStatus:
    row = session.get(SourceStatus, source)
    if row is None:
        row = SourceStatus(source=source)
        session.add(row)
    return row


def _num(value) -> float | None:
    return None if value is None or pd.isna(value) else float(value)


def _upsert(session: Session, instrument_id: int, df: pd.DataFrame) -> int:
    added = 0
    for rec in df.to_dict("records"):
        if _num(rec["close"]) is None:
            continue
        day = pd.Timestamp(rec["date"]).date()
        row = session.get(PriceDaily, (instrument_id, day))
        if row is None:
            row = PriceDaily(instrument_id=instrument_id, date=day)
            session.add(row)
            added += 1
        row.open, row.high, row.low = _num(rec["open"]), _num(rec["high"]), _num(rec["low"])
        row.close = float(rec["close"])
        row.adj_close, row.volume = _num(rec["adj_close"]), _num(rec["volume"])
    return added


def _differs(old: float | None, new: float | None) -> bool:
    if old is None or new is None or old == 0:
        return False
    return abs(new - old) / abs(old) > RESTATE_TOLERANCE


def _restated(session: Session, instrument_id: int, df: pd.DataFrame, last: date) -> bool:
    """True when a fetched row dated before `last` differs from the stored one in close or adj_close
    (split/dividend). The latest stored date and later are ignored: that bar may be a partial intraday
    bar whose close legitimately moves between runs."""
    for rec in df.to_dict("records"):
        day = pd.Timestamp(rec["date"]).date()
        if day >= last:
            continue
        row = session.get(PriceDaily, (instrument_id, day))
        if row is not None and (_differs(row.close, _num(rec["close"]))
                                or _differs(row.adj_close, _num(rec["adj_close"]))):
            return True
    return False


def _count(session: Session, instrument_id: int) -> int:
    return session.scalar(select(func.count()).select_from(PriceDaily)
                          .where(PriceDaily.instrument_id == instrument_id)) or 0


def _fetch_with_retry(
    source: PriceSource, symbol: str, start: date | None, sleep: Callable[[float], None]
) -> pd.DataFrame:
    for attempt in range(ATTEMPTS):
        try:
            return source.fetch_daily(symbol, start)
        except SourceError:
            if attempt == ATTEMPTS - 1:
                raise
            sleep(BACKOFF_SECONDS)
    raise AssertionError("unreachable")


def refresh_prices(
    session: Session,
    instrument: Instrument,
    sources: list[PriceSource],
    sleep: Callable[[float], None] = time.sleep,
) -> RefreshResult:
    last = last_price_date(session, instrument.id)
    start = last - timedelta(days=OVERLAP_DAYS) if last else None
    errors: list[str] = []
    for source in sources:
        symbol = source.symbol_for(instrument)
        if symbol is None:
            continue  # no symbol for this source: skipped, not a failure
        now = datetime.now(timezone.utc)
        try:
            df = _fetch_with_retry(source, symbol, start, sleep)
        except SourceError as exc:
            status = _status(session, source.name)
            status.last_failure, status.last_error = now, str(exc)
            session.commit()
            errors.append(f"{source.name}: {exc}")
            continue
        replace = False
        if not df.empty and last is not None and _restated(session, instrument.id, df, last):
            try:  # split or dividend restated the history: take it again in full
                df = _fetch_with_retry(source, symbol, None, sleep)
                replace = True
            except SourceError as exc:
                status = _status(session, source.name)
                status.last_failure, status.last_error = now, str(exc)
                session.commit()
                errors.append(f"{source.name}: {exc}")
                continue
        if df.empty:
            # Even with stored rows, the 10-day overlap must return something: empty is a miss.
            msg = "no data returned"
            status = _status(session, source.name)
            status.last_failure, status.last_error = now, msg
            session.commit()
            errors.append(f"{source.name}: {msg}")
            continue
        if replace:
            before = _count(session, instrument.id)
            session.execute(delete(PriceDaily).where(PriceDaily.instrument_id == instrument.id))
            session.flush()
            session.expire_all()
            _upsert(session, instrument.id, df)
            session.flush()
            added = max(0, _count(session, instrument.id) - before)
        else:
            added = _upsert(session, instrument.id, df)
        _status(session, source.name).last_success = now
        session.commit()
        return RefreshResult(added, source.name, None)
    return RefreshResult(0, None, "; ".join(errors) or "no usable price source")
