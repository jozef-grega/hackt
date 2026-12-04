import json
from pathlib import Path
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_setting, set_setting
from app.models import Bucket, BucketMember, Instrument

SEED_FILE = Path(__file__).parent / "instruments.json"
_FIELDS = (
    "yahoo_symbol", "stooq_symbol", "name", "exchange", "currency", "quote_unit", "type",
    "domicile", "accumulating", "ter", "theme",
)
# User-verifiable fields: set on first insert only, never overwritten on re-seed.
_INSERT_ONLY_FIELDS = ("ucits", "xtb_available", "tags")


def _load() -> dict:
    return json.loads(SEED_FILE.read_text(encoding="utf-8"))


def seed_universe(session: Session) -> int:
    """Idempotent upsert by symbol. Returns number of seeded instruments.

    An entry's `renamed_from` lists symbols it used to have: a stored instrument under an old symbol
    is renamed in place, so its history, trades and the owner's flags stay with it.
    """
    items = _load()["instruments"]
    for item in items:
        inst = session.scalar(select(Instrument).where(Instrument.symbol == item["symbol"]))
        if inst is None and item.get("renamed_from"):
            inst = session.scalar(select(Instrument).where(Instrument.symbol.in_(item["renamed_from"])))
            if inst is not None:
                inst.symbol = item["symbol"]
        if inst is None:
            inst = Instrument(symbol=item["symbol"])
            for f in _INSERT_ONLY_FIELDS:
                if f in item:
                    setattr(inst, f, item[f])
            session.add(inst)
        for f in _FIELDS:
            if f in item:
                setattr(inst, f, item[f])
    session.flush()
    return len(items)


def apply_risk_profile(session: Session, profile: Literal["cautious", "balanced", "growth"]) -> None:
    alloc = get_setting(session, f"allocation_{profile}")
    for key, spec in _load()["buckets"].items():
        bucket = session.scalar(select(Bucket).where(Bucket.key == key))
        if bucket is None:
            bucket = Bucket(key=key, name=spec["name"])
            session.add(bucket)
        bucket.target_pct = alloc[key]
        symbols = [spec["preferred"], *spec.get("alternatives", [])]
        insts = {
            i.symbol: i
            for i in session.scalars(select(Instrument).where(Instrument.symbol.in_(symbols)))
        }
        bucket.preferred_instrument_id = insts[spec["preferred"]].id
        session.flush()
        existing = set(
            session.scalars(select(BucketMember.instrument_id).where(BucketMember.bucket_id == bucket.id))
        )
        for sym in symbols:
            if sym in insts and insts[sym].id not in existing:
                session.add(BucketMember(bucket_id=bucket.id, instrument_id=insts[sym].id))
    set_setting(session, "opportunity_cap_pct", get_setting(session, f"opportunity_cap_{profile}"))
    set_setting(session, "risk_profile", profile)
    session.flush()
