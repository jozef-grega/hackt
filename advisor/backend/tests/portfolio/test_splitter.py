from datetime import date

import pytest

from app.db import init_db
from app.models import Bucket, BucketMember, Instrument, PriceDaily, Trade
from app.portfolio.splitter import BucketState, Candidate, _plan, plan_deposit, plan_deposit_for


def B(key, pct, core, pref_ch=None, alts=()):
    return BucketState(key, pct, core, Candidate(hash(key) % 1000, key.upper(), pref_ch),
                       [Candidate(1000 + i, s, c) for i, (s, c) in enumerate(alts)])


def balanced(core=(0, 0, 0)):
    return [B("world", 60, core[0]), B("nasdaq100", 25, core[1]), B("tech", 15, core[2])]


def amounts(lines):
    return {ln.bucket_key: ln.amount_eur for ln in lines}


def test_empty_portfolio_uses_target_weights():
    assert amounts(plan_deposit(1000, balanced(), 25, 15)) == {"world": 600, "nasdaq100": 250, "tech": 150}


def test_fills_underweight_first():
    lines = plan_deposit(100, balanced((700, 200, 100)), 25, 15)
    a = amounts(lines)
    assert "world" not in a and a["nasdaq100"] > a["tech"]
    assert sum(a.values()) == pytest.approx(100)
    assert "pp under target" in lines[0].reason


def test_small_lines_merge_into_largest():
    assert amounts(plan_deposit(100, balanced(), 25, 15)) == {"world": 75, "nasdaq100": 25}


def test_deposit_below_min_order_single_line():
    lines = plan_deposit(10, balanced((600, 200, 200)), 25, 15)
    assert len(lines) == 1 and lines[0].bucket_key == "nasdaq100" and lines[0].amount_eur == 10


def test_alternative_chosen_when_cheaper_by_margin():
    lines = plan_deposit(1000, [B("world", 100, 0, 55, [("EUNL", 78), ("X", None)])], 25, 15)
    assert lines[0].symbol == "EUNL"
    assert "EUNL chosen over WORLD (cheaper vs its history: 78 vs 55)" in lines[0].reason


def test_alternative_not_chosen_below_margin():
    lines = plan_deposit(1000, [B("world", 100, 0, 55, [("EUNL", 69.9)])], 25, 15)
    assert lines[0].symbol == "WORLD" and "preferred WORLD" in lines[0].reason


def test_sum_equals_deposit_exactly():
    for amt in (100.01, 333.33, 1234.57, 99.99):
        lines = plan_deposit(amt, balanced((123.45, 67.89, 10.11)), 25, 15)
        assert round(sum(ln.amount_eur for ln in lines), 2) == amt


def test_nonpositive_raises():
    with pytest.raises(ValueError):
        plan_deposit(0, balanced(), 25, 15)


def test_notes_overweight_bucket_is_not_called_merged():
    _, notes = _plan(100, balanced((700, 200, 100)), 25, 15)
    assert notes == ["world: nothing allocated this time (already at or above target)"]


def test_notes_merge_case():
    _, notes = _plan(100, balanced(), 25, 15)
    assert notes == ["tech: nothing allocated this time (below the EUR 25 minimum order, merged into world)"]


def test_notes_below_min_order_single_line():
    _, notes = _plan(10, balanced((600, 200, 200)), 25, 15)
    assert "world: nothing allocated this time (deposit below the EUR 25 minimum order, all of it went to nasdaq100)" in notes
    assert not any("merged" in n for n in notes)


@pytest.fixture
def session():
    return init_db("sqlite://")()


def _inst(s, id, sym, **kw):
    s.add(Instrument(id=id, symbol=sym, yahoo_symbol=sym, name=sym, exchange="X", currency="EUR",
                     type="etf", **{"ucits": True, **kw}))
    s.flush()


def test_opportunity_holdings_ignored(session):
    _inst(session, 1, "VWCE")
    _inst(session, 2, "QQQ")
    session.flush()
    session.add_all([Bucket(id=1, key="world", name="World", target_pct=50, preferred_instrument_id=1),
                     Bucket(id=2, key="nasdaq100", name="Nasdaq", target_pct=50, preferred_instrument_id=2)])
    session.add_all([PriceDaily(instrument_id=i, date=date(2025, 1, 2), close=10.0) for i in (1, 2)])
    session.add_all([
        Trade(id=1, date=date(2025, 1, 2), instrument_id=1, side="buy", qty=100, price=10,
              currency="EUR", bucket_tag="core"),
        Trade(id=2, date=date(2025, 1, 2), instrument_id=2, side="buy", qty=1000, price=10,
              currency="EUR", bucket_tag="opportunity"),
    ])
    session.commit()
    plan = plan_deposit_for(session, 1000)
    assert {ln.bucket_key: ln.amount_eur for ln in plan.lines} == {"nasdaq100": 1000}
    assert plan.as_of == date(2025, 1, 2)


def test_unpriced_holding_noted(session):
    _inst(session, 1, "VWCE")
    session.add(Bucket(id=1, key="world", name="World", target_pct=100, preferred_instrument_id=1))
    session.add(Trade(id=1, date=date(2025, 1, 2), instrument_id=1, side="buy", qty=1, price=10,
                      currency="EUR"))
    session.commit()
    plan = plan_deposit_for(session, 500)
    assert plan.lines[0].symbol == "VWCE"
    assert "no recent price for VWCE; its value was ignored" in plan.notes


def test_unavailable_alternative_never_chosen_even_if_much_cheaper(session):
    _inst(session, 1, "VWCE")
    _inst(session, 2, "EUNL", xtb_available=False)
    session.add(Bucket(id=1, key="world", name="World", target_pct=100, preferred_instrument_id=1))
    session.add(BucketMember(bucket_id=1, instrument_id=2))
    start = date(2024, 1, 1)
    for i in range(300):
        d = date.fromordinal(start.toordinal() + i)
        session.add(PriceDaily(instrument_id=1, date=d, close=100.0 + i))  # rising: expensive
        session.add(PriceDaily(instrument_id=2, date=d, close=100.0 if i < 250 else 40.0))  # crashed
    session.commit()
    from app.portfolio.splitter import _cheapness
    assert _cheapness(session, 2)[0] - _cheapness(session, 1)[0] >= 15  # would win if it were a candidate
    plan = plan_deposit_for(session, 500)
    assert plan.lines[0].symbol == "VWCE" and "EUNL" not in plan.lines[0].reason


def test_non_ucits_etf_never_a_candidate(session):
    _inst(session, 1, "VWCE")
    _inst(session, 2, "SPY", ucits=False)
    session.add(Bucket(id=1, key="world", name="World", target_pct=100, preferred_instrument_id=2))
    session.add(BucketMember(bucket_id=1, instrument_id=1))
    session.commit()
    plan = plan_deposit_for(session, 500)
    assert plan.lines[0].symbol == "VWCE"
