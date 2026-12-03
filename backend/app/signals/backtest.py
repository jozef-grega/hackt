"""Price-only detector backtests (fundamental detectors run in their price-only mode)."""
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import pandas as pd
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.analytics.indicators import forward_returns
from app.db import set_setting
from app.models import Instrument, PriceDaily, Setting
from app.signals.base import Detector, InstrumentContext
from app.signals.detectors import REGISTRY
from app.signals.params import detector_params

HORIZONS = (21, 63, 126, 252)
MIN_HISTORY = 252
COOLDOWN_ROWS = 14  # trading rows (not calendar days) between fires
CACHE_TTL = timedelta(days=7)


@dataclass
class BacktestResult:
    signals: int
    hit_rate: dict[int, float | None]
    avg_return: dict[int, float | None]
    first_date: date | None = None
    last_date: date | None = None


def _price_series(prices: pd.DataFrame) -> pd.Series:
    if "adj_close" in prices.columns:
        return prices["adj_close"].fillna(prices["close"])
    return prices["close"]


def _scan(detector: Detector, prices: pd.DataFrame, instrument, params, step_days: int):
    """Return the forward-return dicts of every fired signal."""
    s = _price_series(prices)
    fired: list[dict[int, float | None]] = []
    idx = MIN_HISTORY
    while idx < len(prices):
        ctx = InstrumentContext(instrument, prices.iloc[: idx + 1], None, None, params or {})
        if detector.evaluate(ctx) is not None:
            fired.append(forward_returns(s, idx, HORIZONS))
            idx += COOLDOWN_ROWS
        else:
            idx += step_days
    return fired


def _aggregate(fired: list[dict[int, float | None]]):
    hit: dict[int, float | None] = {}
    avg: dict[int, float | None] = {}
    for h in HORIZONS:
        vals = [f[h] for f in fired if f[h] is not None]
        hit[h] = sum(v > 0 for v in vals) / len(vals) if vals else None
        avg[h] = sum(vals) / len(vals) if vals else None
    return hit, avg


def backtest_detector(detector: Detector, prices: pd.DataFrame, instrument, params,
                      step_days: int = 5) -> BacktestResult:
    fired = _scan(detector, prices, instrument, params, step_days)
    hit, avg = _aggregate(fired)
    first = prices.index[0] if len(prices) else None
    last = prices.index[-1] if len(prices) else None
    return BacktestResult(len(fired), hit, avg, first, last)


def _load_prices(session: Session, instrument_id: int) -> pd.DataFrame:
    rows = session.execute(
        select(PriceDaily.date, PriceDaily.open, PriceDaily.high, PriceDaily.low, PriceDaily.close,
               PriceDaily.adj_close, PriceDaily.volume)
        .where(PriceDaily.instrument_id == instrument_id).order_by(PriceDaily.date)
    ).all()
    df = pd.DataFrame(rows, columns=["date", "open", "high", "low", "close", "adj_close", "volume"])
    return df.set_index("date")


def _to_json(r: BacktestResult) -> dict:
    return {"signals": r.signals,
            "hit_rate": {str(h): v for h, v in r.hit_rate.items()},
            "avg_return": {str(h): v for h, v in r.avg_return.items()},
            "first_date": r.first_date.isoformat() if r.first_date else None,
            "last_date": r.last_date.isoformat() if r.last_date else None}


def _from_json(d: dict) -> BacktestResult:
    def _d(x):
        return date.fromisoformat(x) if x else None
    return BacktestResult(d["signals"],
                          {int(h): v for h, v in d["hit_rate"].items()},
                          {int(h): v for h, v in d["avg_return"].items()},
                          _d(d["first_date"]), _d(d["last_date"]))


CACHE_PREFIX = "backtest:"


def cached_backtest(session: Session, detector_key: str) -> tuple[datetime, BacktestResult] | None:
    """The cached result and when it was computed (any age), or None. Never computes."""
    row = session.get(Setting, CACHE_PREFIX + detector_key)
    if row is None:
        return None
    return datetime.fromisoformat(row.value["computed_at"]), _from_json(row.value["result"])


def invalidate_backtests(session: Session) -> None:
    """Drop every cached backtest (detector parameters changed). Caller commits."""
    session.execute(delete(Setting).where(Setting.key.like(CACHE_PREFIX + "%")))


def backtest_summary(session: Session, detector_key: str, force: bool = False,
                     step_days: int = 5, params: dict | None = None) -> BacktestResult:
    """Cached pooled backtest over all XTB instruments, run with the detector params from Settings
    (or `params`). Recomputed when missing, older than CACHE_TTL, or forced."""
    cached = None if force else cached_backtest(session, detector_key)
    if cached is not None and datetime.now(timezone.utc) - cached[0] < CACHE_TTL:
        return cached[1]

    params = detector_params(session) if params is None else params
    key = CACHE_PREFIX + detector_key
    detector = REGISTRY[detector_key]
    fired: list[dict[int, float | None]] = []
    first = last = None
    instruments = session.scalars(select(Instrument).where(Instrument.xtb_available.is_(True))).all()
    for inst in instruments:
        prices = _load_prices(session, inst.id)
        if len(prices) < MIN_HISTORY:
            continue
        fired += _scan(detector, prices, inst, params, step_days)
        first = prices.index[0] if first is None else min(first, prices.index[0])
        last = prices.index[-1] if last is None else max(last, prices.index[-1])
    hit, avg = _aggregate(fired)  # pooled observations == weighted by valid observation count
    result = BacktestResult(len(fired), hit, avg, first, last)
    set_setting(session, key, {"computed_at": datetime.now(timezone.utc).isoformat(),
                               "result": _to_json(result)})
    session.commit()
    return result
