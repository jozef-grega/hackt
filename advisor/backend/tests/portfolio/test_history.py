from datetime import date

import pytest

from app.db import init_db
from app.models import FxDaily, Instrument, PriceDaily, Trade
from app.portfolio.history import portfolio_history


@pytest.fixture
def session():
    s = init_db("sqlite://")()
    s.add_all([
        Instrument(id=1, symbol="EUETF.DE", yahoo_symbol="EUETF.DE", name="Euro fund", exchange="XETRA",
                   currency="EUR", quote_unit="major", type="etf"),
        Instrument(id=2, symbol="USCO", yahoo_symbol="USCO", name="US company", exchange="NASDAQ",
                   currency="USD", quote_unit="major", type="stock"),
        Instrument(id=3, symbol="UKCO.L", yahoo_symbol="UKCO.L", name="UK company", exchange="LSE",
                   currency="GBp", quote_unit="minor", type="stock"),
    ])
    s.commit()
    return s


def _prices(s, iid, rows):
    s.add_all(PriceDaily(instrument_id=iid, date=d, close=c) for d, c in rows)
    s.commit()


def _trade(s, id, d, side, qty, price, inst=1, fees=0.0, currency="EUR"):
    s.add(Trade(id=id, date=d, instrument_id=inst, side=side, qty=qty, price=price, fees=fees,
                currency=currency, bucket_tag="core"))
    s.commit()


def test_no_trades_means_no_history(session):
    h = portfolio_history(session, date(2026, 1, 10))
    assert h.points == [] and h.realised_eur is None


def test_value_follows_the_close_and_invested_the_open_lots(session):
    _prices(session, 1, [(date(2026, 1, 1), 90), (date(2026, 1, 2), 100), (date(2026, 1, 5), 110),
                         (date(2026, 1, 6), 120), (date(2026, 1, 7), 130)])
    _trade(session, 1, date(2026, 1, 2), "buy", 10, 100, fees=5)
    _trade(session, 2, date(2026, 1, 6), "sell", 4, 120)
    h = portfolio_history(session, date(2026, 1, 7))
    # Starts on the first trade, one point per trading day.
    assert [(p.date.day, p.value_eur, p.invested_eur) for p in h.points] == [
        (2, 1000, pytest.approx(1005)),
        (5, 1100, pytest.approx(1005)),
        (6, 720, pytest.approx(603)),  # 6 units left at 100.50 each, fees included
        (7, 780, pytest.approx(603)),
    ]
    assert h.realised_eur == pytest.approx(4 * 120 - 4 * 100.5)


def test_converts_to_eur_and_reads_pence(session):
    _prices(session, 2, [(date(2026, 1, 2), 50)])
    _prices(session, 3, [(date(2026, 1, 2), 250)])  # 250 pence = £2.50
    session.add_all([FxDaily(currency="USD", date=date(2026, 1, 1), eur_rate=1.25),
                     FxDaily(currency="GBP", date=date(2026, 1, 1), eur_rate=0.8)])
    session.commit()
    _trade(session, 1, date(2026, 1, 2), "buy", 10, 50, inst=2, currency="USD")
    _trade(session, 2, date(2026, 1, 2), "buy", 100, 250, inst=3, currency="GBp")
    h = portfolio_history(session, date(2026, 1, 2))
    assert h.points[0].value_eur == pytest.approx(10 * 50 / 1.25 + 100 * 2.5 / 0.8)
    assert h.points[0].invested_eur == pytest.approx(h.points[0].value_eur)


def test_one_instrument_only(session):
    _prices(session, 1, [(date(2026, 1, 2), 100)])
    _prices(session, 2, [(date(2026, 1, 2), 50)])
    session.add(FxDaily(currency="USD", date=date(2026, 1, 1), eur_rate=1.0))
    session.commit()
    _trade(session, 1, date(2026, 1, 2), "buy", 1, 100)
    _trade(session, 2, date(2026, 1, 2), "buy", 1, 50, inst=2, currency="USD")
    h = portfolio_history(session, date(2026, 1, 2), instrument_id=2)
    assert [(p.value_eur, p.invested_eur) for p in h.points] == [(50, 50)]


def test_unknown_value_before_a_price_or_rate_exists(session):
    _prices(session, 2, [(date(2026, 1, 5), 50)])
    _trade(session, 1, date(2026, 1, 2), "buy", 1, 50, inst=2, currency="USD")
    h = portfolio_history(session, date(2026, 1, 5))
    assert [(p.date.day, p.value_eur, p.invested_eur) for p in h.points] == [(2, None, None), (5, None, None)]
    assert h.realised_eur is None


def test_everything_sold_is_worth_zero(session):
    _prices(session, 1, [(date(2026, 1, 2), 100), (date(2026, 1, 5), 110)])
    _trade(session, 1, date(2026, 1, 2), "buy", 2, 100)
    _trade(session, 2, date(2026, 1, 5), "sell", 2, 110)
    h = portfolio_history(session, date(2026, 1, 5))
    assert (h.points[-1].value_eur, h.points[-1].invested_eur) == (0, 0)
    assert h.realised_eur == pytest.approx(20)
