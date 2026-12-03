import math
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_session
from app.api.schemas import BucketOut, NotifyTestIn, RiskProfileIn
from app.config import DEFAULTS
from app.db import get_setting, set_setting
from app.models import Bucket, BucketMember, Instrument, Setting
from app.notify.policy import send_test
from app.seed.loader import apply_risk_profile
from app.signals.backtest import invalidate_backtests
from app.signals.params import DETECTOR_PARAM_KEYS

router = APIRouter()

EDITABLE_EXTRA = {"opportunity_cap_pct": 0}  # not a default; set by risk profile, editable by user
# The schedule is fixed in the worker (jobs/worker.py); these are shown but cannot be changed.
READ_ONLY = {"tz", "daily_update_time", "daily_update_days", "intraday_interval_minutes", "intraday_start",
             "intraday_end", "intraday_days"}


def _setting(session: Session, key: str, fallback: object = None) -> object:
    row = session.get(Setting, key)
    return row.value if row is not None else fallback


def effective_settings(session: Session) -> dict:
    out = {k: get_setting(session, k) for k in DEFAULTS}
    out["risk_profile"] = _setting(session, "risk_profile")
    out["opportunity_cap_pct"] = _setting(session, "opportunity_cap_pct",
                                          DEFAULTS["opportunity_cap_balanced"])
    return out


_ALLOC_KEYS = {"world", "nasdaq100", "tech"}
_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_TIME_KEYS = {"notify_quiet_start", "notify_quiet_end", "daily_update_time", "intraday_start", "intraday_end"}
_INT_KEYS = {"rsi_period", "breakout_volume_avg_days", "notify_max_per_day", "intraday_interval_minutes",
             "alert_cooldown_days", "tax_free_approaching_days"}
_POSITIVE = {"rsi_period", "breakout_volume_avg_days", "intraday_interval_minutes", "min_order_eur",
             "breakout_volume_multiple"}
_RATES = {"tax_rate_low", "tax_rate_high", "tax_health_levy_rate"}
_PERCENTS = {"opportunity_cap_cautious", "opportunity_cap_balanced", "opportunity_cap_growth",
             "opportunity_cap_pct", "quality_dip_drawdown_pct", "valuation_low_percentile", "rsi_oversold",
             "notify_min_score", "drift_threshold_pp", "deposit_cheapness_margin"}


def _is_num(v: object) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def validate_setting(key: str, value: object) -> str | None:
    """Return an error message, or None when the value is acceptable for this key."""
    default = EDITABLE_EXTRA[key] if key in EDITABLE_EXTRA else DEFAULTS[key]
    if key.startswith("allocation_"):
        if not isinstance(value, dict) or set(value) != _ALLOC_KEYS:
            return f"{key} must have exactly the keys {', '.join(sorted(_ALLOC_KEYS))}"
        if not all(_is_num(v) and v >= 0 for v in value.values()):
            return f"{key} values must be non-negative numbers"
        if abs(sum(value.values()) - 100) > 0.01:
            return f"{key} must sum to 100"
        return None
    if key == "notify_detectors":
        known = set(default)
        if (not isinstance(value, dict) or not set(value) <= known
                or not all(isinstance(v, bool) for v in value.values())):
            return f"{key} must map detector keys ({', '.join(sorted(known))}) to true/false"
        return None
    if key == "tz":
        try:
            ZoneInfo(value)  # type: ignore[arg-type]
        except (ZoneInfoNotFoundError, ValueError, TypeError, KeyError):
            return "tz must be a valid IANA time zone, e.g. Europe/Bratislava"
        return None
    if key in _TIME_KEYS:
        return None if isinstance(value, str) and _HHMM.match(value) else f"{key} must be HH:MM"
    if default is None:
        return None if value is None or isinstance(value, str) else f"{key} must be text or null"
    if isinstance(default, bool):
        return None if isinstance(value, bool) else f"{key} must be true or false"
    if isinstance(default, (int, float)):
        if not _is_num(value):
            return f"{key} must be a number"
        if key in _INT_KEYS and not float(value).is_integer():
            return f"{key} must be a whole number"
        if value < 0 or (key in _POSITIVE and value <= 0):
            return f"{key} must be {'greater than' if key in _POSITIVE else 'at least'} 0"
        if key in _RATES and value > 1:
            return f"{key} must be between 0 and 1"
        if key in _PERCENTS and value > 100:
            return f"{key} must be between 0 and 100"
        return None
    return None if isinstance(value, type(default)) else f"{key} has the wrong type"


@router.get("/settings")
def get_settings(session: Session = Depends(get_session)) -> dict:
    return effective_settings(session)


@router.put("/settings")
def put_settings(body: dict, session: Session = Depends(get_session)) -> dict:
    allowed = {**DEFAULTS, **EDITABLE_EXTRA}
    unknown = sorted(k for k in body if k not in allowed)
    if unknown:
        raise HTTPException(422, f"unknown setting key(s): {', '.join(unknown)}")
    fixed = sorted(k for k in body if k in READ_ONLY)
    if fixed:
        raise HTTPException(422, f"not editable (the refresh schedule is fixed): {', '.join(fixed)}")
    errors = [e for k, v in body.items() if (e := validate_setting(k, v))]
    if errors:
        raise HTTPException(422, "; ".join(errors))
    params_changed = any(k in DETECTOR_PARAM_KEYS and get_setting(session, k) != v for k, v in body.items())
    for key, value in body.items():
        set_setting(session, key, value)
    if params_changed:
        invalidate_backtests(session)  # the worker recomputes missing backtests (see README)
    session.commit()
    return effective_settings(session)


@router.post("/settings/risk-profile")
def post_risk_profile(body: RiskProfileIn, session: Session = Depends(get_session)) -> dict:
    apply_risk_profile(session, body.profile)
    session.commit()
    return effective_settings(session)


def _bucket_out(session: Session, b: Bucket) -> BucketOut:
    member_ids = sorted(session.scalars(
        select(BucketMember.instrument_id).where(BucketMember.bucket_id == b.id)))
    return BucketOut(key=b.key, name=b.name, target_pct=b.target_pct,
                     preferred_instrument_id=b.preferred_instrument_id,
                     alternative_ids=[i for i in member_ids if i != b.preferred_instrument_id])


@router.get("/buckets", response_model=list[BucketOut])
def get_buckets(session: Session = Depends(get_session)):
    return [_bucket_out(session, b) for b in session.scalars(select(Bucket).order_by(Bucket.id))]


@router.put("/buckets", response_model=list[BucketOut])
def put_buckets(body: list[BucketOut], session: Session = Depends(get_session)):
    buckets = {b.key: b for b in session.scalars(select(Bucket))}
    if sorted(x.key for x in body) != sorted(buckets):
        raise HTTPException(422, f"body must contain exactly the buckets: {', '.join(sorted(buckets))}")
    if abs(sum(x.target_pct for x in body) - 100) > 0.01:
        raise HTTPException(422, "bucket targets must sum to 100")
    if any(x.target_pct < 0 for x in body):
        raise HTTPException(422, "bucket targets must not be negative")
    wanted = {i for x in body for i in ([x.preferred_instrument_id] if x.preferred_instrument_id else [])
              + x.alternative_ids}
    found = set(session.scalars(select(Instrument.id).where(Instrument.id.in_(wanted))))
    if wanted - found:
        raise HTTPException(422, f"unknown instrument id(s): {sorted(wanted - found)}")
    for x in body:
        b = buckets[x.key]
        b.target_pct = x.target_pct
        b.preferred_instrument_id = x.preferred_instrument_id
        members = set(x.alternative_ids)
        if x.preferred_instrument_id:
            members.add(x.preferred_instrument_id)
        existing = {m.instrument_id: m for m in session.scalars(
            select(BucketMember).where(BucketMember.bucket_id == b.id))}
        for iid, m in existing.items():
            if iid not in members:
                session.delete(m)
        for iid in members - existing.keys():
            session.add(BucketMember(bucket_id=b.id, instrument_id=iid))
    session.commit()
    return [_bucket_out(session, b) for b in session.scalars(select(Bucket).order_by(Bucket.id))]


@router.post("/notify/test")
def notify_test(body: NotifyTestIn, session: Session = Depends(get_session)) -> dict:
    try:
        return {"ok": send_test(session, body.channel)}
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
