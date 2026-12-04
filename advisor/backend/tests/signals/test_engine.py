from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest

from app.db import init_db, set_setting
from app.models import Bucket, FundamentalSnapshot, FxDaily, Instrument, PriceDaily, SignalEvent, Trade
from app.portfolio.tax import TaxParams, estimate_sale_tax
from app.signals.engine import evaluate_all, monitor_positions, rescore_open_ideas
from tests.signals.test_detectors import GOOD, dipped

TODAY = date(2026, 12, 3)


@pytest.fixture
def session():
    s = init_db("sqlite://")()
    yield s
    s.close()


def add_inst(session, id_=1, symbol="TST", xtb=True):
    session.add(Instrument(id=id_, symbol=symbol, yahoo_symbol=symbol, name=symbol, exchange="X",
                           currency="EUR", type="stock", xtb_available=xtb))
    session.commit()


def add_prices(session, inst_id, close, end):
    close = np.asarray(close, dtype=float)
    idx = pd.bdate_range(end=end, periods=len(close))
    for d, c in zip(idx, close):
        session.add(PriceDaily(instrument_id=inst_id, date=d.date(), open=c, high=c, low=c, close=c,
                               adj_close=c, volume=1000.0))
    session.commit()


def dip_setup(session, end=TODAY):
    add_inst(session)
    add_prices(session, 1, dipped(), end)
    session.add(FundamentalSnapshot(instrument_id=1, as_of=end, metrics=GOOD))
    session.commit()


def test_stale_instrument_skipped(session):
    dip_setup(session, end=TODAY - timedelta(days=8))
    assert evaluate_all(session, TODAY) == []
    assert session.query(SignalEvent).count() == 0


def test_dedupe_within_cooldown(session):
    dip_setup(session)
    first = evaluate_all(session, TODAY)
    assert [e.detector for e in first].count("quality_dip") == 1
    assert evaluate_all(session, TODAY + timedelta(days=1)) == []
    # past the 14-day cooldown the signal may fire again (prices still fresh enough via later today)
    add_prices(session, 1, [105.0] * 10, TODAY + timedelta(days=20))
    again = evaluate_all(session, TODAY + timedelta(days=20))
    assert any(e.detector == "quality_dip" for e in again)


def test_payload_contains_after_tax_on_1000(session):
    dip_setup(session)
    ev = next(e for e in evaluate_all(session, TODAY) if e.detector == "quality_dip")
    p = ev.payload
    assert p["exit_target"] == pytest.approx(105.0 * 1.30) and p["instrument_id"] == 1
    gain = 1000 * 0.30
    tp = TaxParams.from_settings(session)
    tax = estimate_sale_tax(gain, TODAY, TODAY, 0.0, tp.other_income_eur, tp).tax_eur
    assert p["after_tax_eur"] == pytest.approx(gain - tax, abs=0.01)
    assert p["backtest"]["signals"] >= 0 and "hit_rate" in p["backtest"]
    assert ev.score == p["score"] and p["reasons"]


def test_allocation_drift_event_has_no_instrument(session):
    add_inst(session)
    add_prices(session, 1, [10.0] * 5, TODAY)
    session.add_all([Bucket(key="a", name="A", target_pct=50, preferred_instrument_id=1),
                     Bucket(key="b", name="B", target_pct=50)])
    session.add(Trade(date=TODAY - timedelta(days=5), instrument_id=1, side="buy", qty=10, price=10,
                      currency="EUR", bucket_tag="core"))
    session.commit()
    ev = [e for e in evaluate_all(session, TODAY) if e.detector == "allocation_drift"]
    assert {e.payload["bucket_key"] for e in ev} == {"a", "b"}
    assert all(e.instrument_id is None for e in ev)
    assert evaluate_all(session, TODAY + timedelta(days=1)) == []


def buy(session, tag, target=None, stop=None, buy_date=None):
    t = Trade(date=buy_date or TODAY - timedelta(days=30), instrument_id=1, side="buy", qty=10, price=100,
              currency="EUR", bucket_tag=tag, target_price=target, stop_price=stop)
    session.add(t)
    session.commit()
    return t


def test_target_hit_creates_sell_suggestion_for_opportunity_only(session):
    add_inst(session)
    core = buy(session, "core", target=110)
    opp = buy(session, "opportunity", target=110)
    events = monitor_positions(session, TODAY, lambda i: 120.0)
    assert [e.detector for e in events] == ["position_target_hit"]
    e = events[0]
    assert e.score == 90 and e.payload["trade_id"] == opp.id != core.id
    assert e.payload["estimated_tax_eur"] >= 0
    assert monitor_positions(session, TODAY + timedelta(days=1), lambda i: 120.0) == []
    assert monitor_positions(session, TODAY, lambda i: None) == []


def test_stop_hit_mentions_days_to_tax_free(session):
    add_inst(session)
    opp = buy(session, "opportunity", target=200, stop=90, buy_date=TODAY - timedelta(days=340))
    events = monitor_positions(session, TODAY, lambda i: 80.0)
    assert [e.detector for e in events] == ["position_stop_hit"]
    e = events[0]
    assert e.score == 95 and e.payload["trade_id"] == opp.id
    days = e.payload["days_to_tax_free"]
    assert 0 < days <= 60
    assert any(f"Tax-free in {days} days" in r and "selling now would cost" in r for r in e.payload["reasons"])


def test_detector_exception_does_not_abort(session, monkeypatch):
    dip_setup(session)
    from app.signals import engine

    class Boom:
        def evaluate(self, ctx):
            raise RuntimeError("x")

    monkeypatch.setitem(engine.REGISTRY, "boom", Boom())
    assert any(e.detector == "quality_dip" for e in evaluate_all(session, TODAY))


class FakeAnalyst:
    def analyse(self, event):
        return f"note for {event.detector}"


def test_analyst_note_stored_when_not_none(session):
    dip_setup(session)
    events = evaluate_all(session, TODAY, analyst=FakeAnalyst())
    dip = next(e for e in events if e.detector == "quality_dip")
    assert dip.payload["analyst_note"] == "note for quality_dip"
    session.expire_all()
    assert session.get(SignalEvent, dip.id).payload["analyst_note"] == "note for quality_dip"


def test_noop_analyst_adds_no_note(session):
    dip_setup(session)
    events = evaluate_all(session, TODAY)
    assert events and all("analyst_note" not in e.payload for e in events)


def test_detector_thresholds_come_from_settings(session):
    dip_setup(session)
    set_setting(session, "quality_dip_drawdown_pct", 35)  # the fixture dips 30 %
    session.commit()
    assert not any(e.detector == "quality_dip" for e in evaluate_all(session, TODAY))
    set_setting(session, "quality_dip_drawdown_pct", 25)
    session.commit()
    dip = next(e for e in evaluate_all(session, TODAY) if e.detector == "quality_dip")
    # 2 points per point of dip past the 25 % setting; the +10 quality bonus and the -10 for sitting at
    # its year low cancel out in this fixture.
    assert dip.score == pytest.approx(50 + (30 - 25) * 2)


def test_drift_threshold_from_settings(session):
    add_inst(session)
    add_prices(session, 1, [10.0] * 5, TODAY)
    session.add_all([Bucket(key="a", name="A", target_pct=50, preferred_instrument_id=1),
                     Bucket(key="b", name="B", target_pct=50)])
    session.add(Trade(date=TODAY - timedelta(days=5), instrument_id=1, side="buy", qty=10, price=10,
                      currency="EUR", bucket_tag="core"))
    set_setting(session, "drift_threshold_pp", 60)  # actual drift is 50 pp
    session.commit()
    assert not any(e.detector == "allocation_drift" for e in evaluate_all(session, TODAY))


def test_tax_free_window_from_settings(session):
    add_inst(session)
    add_prices(session, 1, [120.0] * 5, TODAY)
    # becomes tax-free in ~45 days: outside the default 30-day window, inside a 60-day one
    buy(session, "core", buy_date=TODAY - timedelta(days=365 - 44))
    assert not any(e.detector == "tax_free_milestone" for e in evaluate_all(session, TODAY))
    set_setting(session, "tax_free_approaching_days", 60)
    session.commit()
    assert any(e.detector == "tax_free_milestone" for e in evaluate_all(session, TODAY + timedelta(days=1)))


def test_gbp_minor_target_compared_in_pence(session):
    session.add(Instrument(id=1, symbol="UKX", yahoo_symbol="UKX.L", name="UK", exchange="LSE",
                           currency="GBp", quote_unit="minor", type="stock"))
    session.add(FxDaily(currency="GBP", date=TODAY - timedelta(days=40), eur_rate=0.8))
    session.commit()
    # bought 10 at 1000p (= GBP 10.00), target 1100p; the latest close is 1200p (GBP 12.00)
    t = Trade(date=TODAY - timedelta(days=30), instrument_id=1, side="buy", qty=10, price=1000.0,
              currency="GBp", bucket_tag="opportunity", target_price=1100.0)
    session.add(t)
    session.commit()
    assert monitor_positions(session, TODAY, lambda i: 1050.0) == []  # 1050p is below the 1100p target
    events = monitor_positions(session, TODAY, lambda i: 1200.0)
    assert [e.detector for e in events] == ["position_target_hit"]
    p = events[0].payload
    assert p["price"] == 1200.0 and p["target_price"] == 1100.0 and p["price_unit"] == "GBp"
    assert "1200.00 GBp against 1100.00 GBp" in p["reasons"][0]
    # EUR gain: 10 * (12.00 - 10.00) GBP / 0.8
    assert p["unrealised_gain_eur"] == pytest.approx(25.0)


def test_valuation_low_uses_stored_pe_history(session):
    add_inst(session)
    add_prices(session, 1, dipped(), TODAY)
    for k in range(12):  # quarterly P/E 30..41 over ~3 years
        session.add(FundamentalSnapshot(instrument_id=1, as_of=TODAY - timedelta(days=1100 - k * 91),
                                        metrics={"pe_ttm": 30.0 + k}))
    session.add(FundamentalSnapshot(instrument_id=1, as_of=TODAY, metrics={**GOOD, "pe_ttm": 12.0}))
    session.commit()
    val = next(e for e in evaluate_all(session, TODAY) if e.detector == "valuation_low")
    assert val.payload["price_only"] is False
    assert val.payload["metrics"]["pe_now"] == 12.0 and "cheap_pe" in val.payload["metrics"]


def test_missing_fx_keeps_signal_without_after_tax(session, monkeypatch):
    from app.data.fx import FxMissing
    from app.signals import engine

    dip_setup(session)

    def no_rate(*a, **kw):
        raise FxMissing("USD", TODAY)

    monkeypatch.setattr(engine, "year_summary", no_rate)
    dip = next(e for e in evaluate_all(session, TODAY) if e.detector == "quality_dip")
    assert dip.payload["after_tax_eur"] is None


def test_rescore_updates_open_ideas_in_place_and_retires_the_rest(session):
    dip_setup(session)
    ev = next(e for e in evaluate_all(session, TODAY) if e.detector == "quality_dip")
    session.commit()
    # As an older release scored it, plus an idea the rules no longer support.
    ev.score, ev.payload = 100.0, {**ev.payload, "exit_target": 150.0}
    gone = SignalEvent(detector="trend_breakout", instrument_id=1, date=TODAY, score=99, status="new", payload={})
    done = SignalEvent(detector="valuation_low", instrument_id=1, date=TODAY, score=99, status="acted", payload={})
    session.add_all([gone, done])
    session.commit()
    rescored, dismissed = rescore_open_ideas(session, TODAY)
    assert dismissed == 1 and rescored >= 1  # the fixture also raises other ideas, rescored alike
    assert ev.id is not None and ev.status == "new"
    assert ev.score == pytest.approx(70) and ev.payload["exit_target"] == pytest.approx(105 * 1.30)
    assert gone.status == "dismissed" and "updated rules" in gone.payload["retired"]
    assert done.score == 99 and done.status == "acted"  # what you acted on is history, left alone
