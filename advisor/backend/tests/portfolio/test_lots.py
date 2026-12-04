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


def test_build_lots_rejects_bad_side_and_qty():
    with pytest.raises(ValueError):
        build_lots([T(1, date(2025, 1, 1), "BUY", 1, 100)], ident)
    for qty in (0, -1):
        for side in ("buy", "sell"):
            with pytest.raises(ValueError):
                build_lots([T(1, date(2025, 1, 1), side, qty, 100)], ident)


def test_trade_in_validation():
    from pydantic import ValidationError

    base = dict(date=date(2025, 1, 1), instrument_id=1, side="buy", qty=1, price=1, currency="EUR")
    TradeIn(**base)
    for bad in ({"side": "BUY"}, {"qty": 0}, {"qty": -1}, {"price": -1}, {"fees": -1}):
        with pytest.raises(ValidationError):
            TradeIn(**{**base, **bad})


def test_fx_rates_pinned_to_buy_and_sell_dates():
    rates = {date(2025, 1, 1): 1.0, date(2025, 2, 1): 2.0}
    fx = lambda amount, currency, on: amount / rates[on]
    trades = [
        Trade(id=1, date=date(2025, 1, 1), instrument_id=1, side="buy", qty=10, price=10,
              fees=0, currency="USD", bucket_tag="core"),
        Trade(id=2, date=date(2025, 2, 1), instrument_id=1, side="sell", qty=10, price=20,
              fees=0, currency="USD", bucket_tag="core"),
    ]
    _, gains = build_lots(trades, fx)
    assert gains[0].gain_eur == pytest.approx(100 - 100)  # proceeds 200/2 at sell FX minus cost 100/1 at buy FX
    lots, _ = build_lots(trades[:1], fx)
    assert lots[0].cost_per_unit_eur == pytest.approx(10)


def test_minor_unit_instrument_with_fx(session):
    session.add(Instrument(id=1, symbol="UKX", yahoo_symbol="UKX", name="U", exchange="LSE",
                           currency="GBp", quote_unit="minor", type="stock"))
    session.add(FxDaily(currency="GBP", date=date(2025, 1, 1), eur_rate=0.5))
    session.add(PriceDaily(instrument_id=1, date=date(2025, 2, 1), close=1050.0))
    session.add(Trade(date=date(2025, 1, 1), instrument_id=1, side="buy", qty=1, price=1000,
                      fees=0, currency="GBp", bucket_tag="core"))
    session.commit()
    [h] = holdings(session, date(2025, 2, 1))
    assert h.cost_eur == pytest.approx(20.0)   # 10.00 GBP / 0.5
    assert h.value_eur == pytest.approx(21.0)  # 10.50 GBP / 0.5


def test_mixed_bucket_tag(session):
    session.add(Instrument(id=1, symbol="AAA", yahoo_symbol="AAA", name="A", exchange="X",
                           currency="EUR", type="stock"))
    session.add_all([
        Trade(date=date(2025, 1, 1), instrument_id=1, side="buy", qty=1, price=10, fees=0,
              currency="EUR", bucket_tag="core"),
        Trade(date=date(2025, 1, 2), instrument_id=1, side="buy", qty=1, price=10, fees=0,
              currency="EUR", bucket_tag="opportunity"),
    ])
    session.commit()
    [h] = holdings(session, date(2025, 3, 1))
    assert h.bucket_tag == "mixed"


def test_conversion_fee_in_eur_adds_to_cost_and_comes_off_proceeds():
    def usd(amount, currency, on):
        return amount / 1.25  # 1 EUR = 1.25 USD

    buy = Trade(id=1, date=date(2025, 1, 1), instrument_id=1, side="buy", qty=10, price=100, fees=0,
                fx_fee_eur=4.0, currency="USD", bucket_tag="core")
    sell = Trade(id=2, date=date(2025, 2, 1), instrument_id=1, side="sell", qty=5, price=125, fees=0,
                 fx_fee_eur=2.5, currency="USD", bucket_tag="core")
    lots, gains = build_lots([buy, sell], usd)
    assert lots[0].cost_per_unit_eur == pytest.approx((1000 / 1.25 + 4) / 10)  # 80.40 €
    assert gains[0].gain_eur == pytest.approx(5 * 125 / 1.25 - 2.5 - 5 * 80.4)
