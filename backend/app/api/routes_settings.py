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

router = APIRouter()

EDITABLE_EXTRA = {"opportunity_cap_pct": 0}  # not a default; set by risk profile, editable by user


def _setting(session: Session, key: str, fallback: object = None) -> object:
    row = session.get(Setting, key)
    return row.value if row is not None else fallback


def effective_settings(session: Session) -> dict:
    out = {k: get_setting(session, k) for k in DEFAULTS}
    out["risk_profile"] = _setting(session, "risk_profile")
    out["opportunity_cap_pct"] = _setting(session, "opportunity_cap_pct",
                                          DEFAULTS["opportunity_cap_balanced"])
    return out


def _type_ok(value: object, default: object) -> bool:
    if default is None:
        return value is None or isinstance(value, str)
    if isinstance(default, bool):
        return isinstance(value, bool)
    if isinstance(default, (int, float)):
        if isinstance(value, bool):
            return False
        return isinstance(value, (int, float)) if isinstance(default, float) else isinstance(value, int)
    return isinstance(value, type(default))


@router.get("/settings")
def get_settings(session: Session = Depends(get_session)) -> dict:
    return effective_settings(session)


@router.put("/settings")
def put_settings(body: dict, session: Session = Depends(get_session)) -> dict:
    allowed = {**DEFAULTS, **EDITABLE_EXTRA}
    unknown = sorted(k for k in body if k not in allowed)
    if unknown:
        raise HTTPException(422, f"unknown setting key(s): {', '.join(unknown)}")
    bad = sorted(k for k, v in body.items() if not _type_ok(v, allowed[k]))
    if bad:
        raise HTTPException(422, f"wrong value type for: {', '.join(bad)}")
    for key, value in body.items():
        set_setting(session, key, value)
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
