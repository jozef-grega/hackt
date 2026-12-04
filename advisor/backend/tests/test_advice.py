from datetime import date, timedelta

import pytest

from app.advice.actions import actions
from app.advice.orders import order_for, portfolio_room
from app.advice.setup import setup_status
from app.db import init_db, set_setting
from app.models import FxDaily, Instrument, PriceDaily, SignalEvent, Trade

TODAY = date.today()


@pytest.fixture
def s():
    session = init_db("sqlite://")()
    session.add_all([
        Instrument(id=1, symbol="CORE.DE", yahoo_symbol="CORE.DE", name="Core fund", exchange="XETRA",
                   currency="EUR", quote_unit="major", type="etf", xtb_available=True, tags=["verify-on-xtb"]),
        Instrument(id=2, symbol="USCO", yahoo_symbol="USCO", name="US company", exchange="NASDAQ",
                   currency="USD", quote_unit="major", type="stock", xtb_available=True, tags=[]),
        Instrument(id=3, symbol="OFF", yahoo_symbol="OFF", name="Not on XTB", exchange="NYSE",
                   currency="USD", quote_unit="major", type="stock", xtb_available=False, tags=[]),
        FxDaily(currency="USD", date=TODAY - timedelta(days=400), eur_rate=1.25),
    ])
    for iid, close in ((1, 100.0), (2, 200.0), (3, 50.0)):
        session.add(PriceDaily(instrument_id=iid, date=TODAY - timedelta(days=1), close=close))
    session.commit()
    return session


def _idea(s, id, detector, inst=2, score=80.0, status="new", days_ago=0, **payload):
    e = SignalEvent(id=id, detector=detector, instrument_id=inst, date=TODAY - timedelta(days=days_ago),
                    score=score, status=status, payload=payload)
    s.add(e)
    s.commit()
    return e


def _buy(s, id, inst=1, qty=10, price=100.0, tag="core", days_ago=60, currency="EUR"):
    s.add(Trade(id=id, date=TODAY - timedelta(days=days_ago), instrument_id=inst, side="buy", qty=qty, price=price,
                fees=0, currency=currency, bucket_tag=tag))
    s.commit()


# Orders


def test_no_short_term_buy_before_there_is_a_portfolio(s):
    e = _idea(s, 1, "quality_dip", metrics={"price": 200.0}, stop=184.0, exit_target=230.0)
    o = order_for(s, e, portfolio_room(s, TODAY))
    assert o["amount_eur"] is None and "deposits first" in o["note"]
    assert o["stop_pct"] == pytest.approx(-8.0) and o["target_pct"] == pytest.approx(15.0)
    assert o["text"].startswith("Buy USCO at about 200,00 USD, stop loss 184,00 (-8,0 %)")


def test_buy_is_sized_to_the_opportunity_cap_and_converted_to_units(s):
    _buy(s, 1, qty=100, price=100.0)  # 10 000 € core, cap 20 % -> 2 000 € room; position size 1 000 €
    set_setting(s, "alert_position_eur", 5000)
    s.commit()
    e = _idea(s, 1, "quality_dip", metrics={"price": 200.0}, stop=184.0, exit_target=230.0)
    o = order_for(s, e, portfolio_room(s, TODAY))
    assert o["amount_eur"] == 2000 and "within your 20 % limit" in o["note"]
    assert o["units"] == pytest.approx(2000 / (200 / 1.25))  # 200 USD = 160 €
    assert o["text"].startswith("Buy 2 000 € of USCO (about 12,50 units at 200,00 USD)")


def test_no_buy_when_the_cap_is_used_up(s):
    _buy(s, 1, qty=10, price=100.0)
    _buy(s, 2, inst=2, qty=10, price=200.0, tag="opportunity", currency="USD")  # 1 600 € of 2 600 €
    e = _idea(s, 1, "trend_breakout", metrics={"price": 200.0})
    o = order_for(s, e, portfolio_room(s, TODAY))
    assert o["amount_eur"] is None and "already use your 20 % limit" in o["note"]


def test_sell_alert_sells_the_short_term_lots(s):
    _buy(s, 1, inst=2, qty=3, price=180.0, tag="opportunity", currency="USD")
    e = _idea(s, 1, "position_target_hit", price=200.0, unrealised_gain_eur=48.0)
    o = order_for(s, e, portfolio_room(s, TODAY))
    assert o["side"] == "sell" and o["units"] == 3 and o["text"] == "Sell 3 units of USCO (your short-term lots)"


def test_portfolio_level_ideas_have_no_order(s):
    e = _idea(s, 1, "allocation_drift", inst=None)
    assert order_for(s, e, portfolio_room(s, TODAY)) is None


# What to do now


def test_new_user_is_told_to_plan_a_deposit(s):
    kinds = [a["kind"] for a in actions(s, TODAY)]
    assert kinds == ["deposit"]


def test_actions_are_ranked_sell_first_then_ideas_then_deposit_then_hold(s):
    _buy(s, 1, inst=2, qty=3, price=180.0, tag="opportunity", currency="USD")
    _idea(s, 1, "position_target_hit", price=200.0, unrealised_gain_eur=48.0)
    _idea(s, 2, "quality_dip", score=82, metrics={"price": 200.0})
    _idea(s, 3, "valuation_low", score=65, metrics={"price": 200.0})  # same stock: counted once
    _idea(s, 8, "trend_breakout", inst=1, score=70, metrics={"price": 100.0})
    _idea(s, 4, "valuation_low", score=40, metrics={"price": 200.0})  # below the minimum score
    _idea(s, 5, "quality_dip", score=90, days_ago=20, metrics={"price": 200.0})  # too old to be "now"
    _idea(s, 6, "quality_dip", inst=3, score=95, metrics={"price": 50.0})  # not on XTB
    _idea(s, 7, "tax_free_milestone", inst=2, score=70, metrics={"days_to_tax_free": 12})
    got = actions(s, TODAY)
    assert [a["kind"] for a in got] == ["sell", "cap", "ideas", "deposit", "tax_free"]
    assert got[0]["title"] == "Sell alert: USCO reached your target" and "+48 €" in got[0]["detail"]
    assert got[2]["title"] == "2 strong ideas worth a look" and got[2]["signal_id"] == 2
    assert got[4]["title"] == "Hold USCO a little longer: tax-free in 12 days"


def test_nothing_urgent_after_a_recent_deposit(s):
    _buy(s, 1, days_ago=3)
    got = actions(s, TODAY)
    assert [a["kind"] for a in got] == ["ok"]


def test_stale_prices_are_flagged(s):
    s.query(PriceDaily).delete()
    s.add(PriceDaily(instrument_id=1, date=TODAY - timedelta(days=10), close=100.0))
    s.commit()
    assert "stale" in [a["kind"] for a in actions(s, TODAY)]


# Getting started


def test_setup_steps_follow_the_data_and_the_owner(s):
    st = setup_status(s)
    assert {x["key"]: x["done"] for x in st["steps"]} == {
        "xtb": False, "profile": False, "notifications": False, "holdings": False}
    assert st["steps"][0]["remaining"] == 1 and st["complete"] is False
    s.get(Instrument, 1).tags = []
    set_setting(s, "setup_profile_confirmed", True)
    set_setting(s, "setup_notifications_done", True)
    s.commit()
    _buy(s, 1)
    st = setup_status(s)
    assert st["complete"] is True and all(x["done"] for x in st["steps"])
