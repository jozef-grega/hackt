from sqlalchemy import func, select

from app.db import get_setting, init_db
from app.models import Bucket, Instrument
from app.seed.loader import apply_risk_profile, seed_universe


def _session():
    return init_db("sqlite://")()


def test_seed_is_idempotent():
    with _session() as s:
        n1 = seed_universe(s)
        s.commit()
        c1 = s.scalar(select(func.count()).select_from(Instrument))
        seed_universe(s)
        s.commit()
        c2 = s.scalar(select(func.count()).select_from(Instrument))
    assert n1 == c1 == c2 and c1 > 25


def test_seed_has_no_non_ucits_etf():
    with _session() as s:
        seed_universe(s)
        etfs = s.scalars(select(Instrument).where(Instrument.type == "etf")).all()
    assert etfs and all(e.ucits for e in etfs)
    assert all(e.xtb_available and 'verify-on-xtb' in e.tags for e in s.scalars(select(Instrument)))


def test_apply_risk_profile_balanced():
    with _session() as s:
        seed_universe(s)
        apply_risk_profile(s, "balanced")
        apply_risk_profile(s, "balanced")
        s.commit()
        buckets = {b.key: b for b in s.scalars(select(Bucket))}
        assert {k: b.target_pct for k, b in buckets.items()} == {"world": 60, "nasdaq100": 25, "tech": 15}
        assert sum(b.target_pct for b in buckets.values()) == 100
        assert buckets["world"].preferred_instrument_id is not None
        assert get_setting(s, "opportunity_cap_pct") == 20


def test_reseed_preserves_user_xtb_flag_and_tags():
    with _session() as s:
        seed_universe(s)
        s.commit()
        inst = s.scalar(select(Instrument).where(Instrument.symbol == "AAPL"))
        inst.xtb_available = False
        inst.tags = []
        inst.name = "stale name"
        inst.ter = 9.9
        s.commit()
        seed_universe(s)
        s.commit()
        inst = s.scalar(select(Instrument).where(Instrument.symbol == "AAPL"))
        assert inst.xtb_available is False
        assert inst.tags == []
        assert inst.name == "Apple Inc."


def test_renamed_ticker_is_renamed_in_place_keeping_owner_flags():
    with _session() as s:
        seed_universe(s)
        new = s.scalar(select(Instrument).where(Instrument.symbol == "WTI2.DE"))
        # An older database: the same fund under its old symbol, flagged by the owner.
        new.symbol, new.yahoo_symbol, new.currency, new.xtb_available = "WTAI.AS", "WTAI.AS", "USD", False
        s.commit()
        old_id = new.id
        count = s.scalar(select(func.count()).select_from(Instrument))
        seed_universe(s)
        s.commit()
        inst = s.scalar(select(Instrument).where(Instrument.symbol == "WTI2.DE"))
        assert inst.id == old_id
        assert (inst.yahoo_symbol, inst.currency, inst.exchange) == ("WTI2.DE", "EUR", "XETRA")
        assert inst.xtb_available is False  # the owner's own check is kept
        assert s.scalar(select(Instrument).where(Instrument.symbol == "WTAI.AS")) is None
        assert s.scalar(select(func.count()).select_from(Instrument)) == count
