from datetime import date

import pytest

from app.db import init_db
from app.models import FxDaily, Instrument, PriceDaily, Trade
from app.portfolio.lots import OversellError, TradeIn, add_trade, build_lots, holdings, tax_free_date


def T(id, d, side, qty, price, fees=0.0, inst=1, tag="core"):
    return Trade(id=id, date=d, instrument_id=inst, side=side, qty=qty, price=price,
                 fees=fees, currency="EUR", bucket_tag=tag)


def ident(amount, currency, on):
    return amount


def test_fifo_partial_sell():
    lots, gains = build_lots([
        T(1, date(2025, 1, 1), "buy", 10, 100),
        T(2, date(2025, 2, 1), "buy", 10, 120),
        T(3, date(2025, 3, 1), "sell", 15, 130),
    ], ident)
    assert [g.gain_eur for g in gains] == [pytest.approx(300), pytest.approx(50)]
    assert len(lots) == 1 and lots[0].qty_open == 5 and lots[0].cost_per_unit_eur == 120


def test_out_of_order_entry_sorted_by_date():
    lots, gains = build_lots([
        T(1, date(2025, 3, 1), "sell", 5, 130),
        T(2, date(2025, 1, 1), "buy", 10, 100),
    ], ident)
    assert gains[0].gain_eur == pytest.approx(150)
    assert lots[0].qty_open == 5


def test_oversell_raises():
    with pytest.raises(OversellError):
        build_lots([T(1, date(2025, 1, 1), "buy", 1, 100), T(2, date(2025, 2, 1), "sell", 2, 100)], ident)


def test_tax_free_date_is_after_one_year():
    assert tax_free_date(date(2026, 1, 15)) == date(2027, 1, 16)
    assert tax_free_date(date(2024, 2, 29)) == date(2025, 3, 2)


def test_fees_included_in_cost_basis():
    lots, gains = build_lots([
        T(1, date(2025, 1, 1), "buy", 10, 100, fees=10),
        T(2, date(2025, 2, 1), "sell", 10, 110, fees=5),
    ], ident)
    assert gains[0].gain_eur == pytest.approx(1100 - 5 - 1010)


@pytest.fixture
def session():
    return init_db("sqlite://")()


def test_holdings_value_in_eur_with_usd_listing(session):
    session.add(Instrument(id=1, symbol="AAA", yahoo_symbol="AAA", name="A", exchange="X",
                           currency="USD", type="stock"))
    session.add_all([FxDaily(currency="USD", date=date(2025, 1, 1), eur_rate=1.0),
                     FxDaily(currency="USD", date=date(2025, 6, 1), eur_rate=2.0)])
    session.add(PriceDaily(instrument_id=1, date=date(2025, 6, 1), close=40.0))
    session.add(Trade(date=date(2025, 1, 1), instrument_id=1, side="buy", qty=10, price=20,
                      fees=0, currency="USD", bucket_tag="core"))
    session.commit()
    [h] = holdings(session, date(2025, 6, 2))
    assert h.cost_eur == pytest.approx(200)
    assert h.value_eur == pytest.approx(200)  # 400 USD / 2.0
    assert h.unrealised_eur == pytest.approx(0)
    assert h.bucket_tag == "core"
    assert h.next_tax_free_date == date(2026, 1, 2)
    assert h.days_to_tax_free == (date(2026, 1, 2) - date(2025, 6, 2)).days


def test_holdings_without_price_and_add_trade_oversell(session):
    session.add(Instrument(id=1, symbol="AAA", yahoo_symbol="AAA", name="A", exchange="X",
                           currency="EUR", type="stock"))
    session.commit()
    base = dict(instrument_id=1, qty=5, price=10, currency="EUR")
    add_trade(session, TradeIn(date=date(2025, 1, 1), side="buy", **base))
    with pytest.raises(OversellError):
        add_trade(session, TradeIn(date=date(2025, 2, 1), side="sell", **{**base, "qty": 6}))
    [h] = holdings(session, date(2025, 3, 1))
    assert h.value_eur is None and h.unrealised_eur is None
