from datetime import date

import pytest

from app.db import init_db
from app.models import Instrument, Trade
from app.portfolio.lots import Lot
from app.portfolio.tax import TaxParams, estimate_sale_tax, wait_benefit, year_summary

P = TaxParams(0.19, 48441.43, 0.25, 500, 500000, False, 0.15)
BUY = date(2025, 1, 1)
SHORT_SELL = date(2025, 6, 1)


def test_long_term_is_exempt():
    e = estimate_sale_tax(10000, BUY, date(2026, 1, 2), 0, 0, P)
    assert e.exempt and e.tax_eur == 0


def test_long_term_cap_excess_taxed():
    e = estimate_sale_tax(2000, BUY, date(2026, 1, 2), 0, 0, P, ytd_long_term_gains_eur=499_500)
    assert not e.exempt and e.tax_eur == pytest.approx(0.19 * 1000)


def test_short_term_uses_500_exemption():
    e = estimate_sale_tax(1000, BUY, SHORT_SELL, 0, 0, P)
    assert not e.exempt and e.tax_eur == 95.00


def test_exemption_already_used():
    assert estimate_sale_tax(1000, BUY, SHORT_SELL, 500, 0, P).tax_eur == 190.00


def test_loss_is_zero():
    e = estimate_sale_tax(-50, BUY, SHORT_SELL, 0, 0, P)
    assert e.tax_eur == 0 and not e.exempt and e.reason.startswith("loss")


def test_25_percent_above_threshold():
    # taxable 1000; 400 of room left under threshold
    e = estimate_sale_tax(1500, BUY, SHORT_SELL, 0, P.threshold_eur - 400, P)
    assert e.tax_eur == pytest.approx(400 * 0.19 + 600 * 0.25)


def test_health_levy_toggle():
    on = TaxParams(0.19, 48441.43, 0.25, 500, 500000, True, 0.15)
    assert estimate_sale_tax(1000, BUY, SHORT_SELL, 0, 0, on).tax_eur == 170.00


def test_wait_benefit_days():
    lot = Lot(1, BUY, 10, 100.0, "core", 1)
    w = wait_benefit(lot, 200.0, date(2025, 12, 1), P)
    assert w.days_to_tax_free == (date(2026, 1, 2) - date(2025, 12, 1)).days
    assert w.tax_now_eur == 95.00
    assert wait_benefit(lot, 200.0, date(2026, 2, 1), P).days_to_tax_free == 0


def test_year_summary():
    s = init_db("sqlite://")()
    s.add(Instrument(id=1, symbol="X", yahoo_symbol="X", exchange="X", name="X", currency="EUR", type="stock"))
    s.add_all([
        Trade(id=1, date=date(2024, 1, 1), instrument_id=1, side="buy", qty=10, price=100, fees=0, currency="EUR", bucket_tag="core"),
        Trade(id=2, date=date(2025, 6, 1), instrument_id=1, side="buy", qty=10, price=100, fees=0, currency="EUR", bucket_tag="core"),
        Trade(id=3, date=date(2025, 7, 1), instrument_id=1, side="sell", qty=20, price=200, fees=0, currency="EUR", bucket_tag="core"),
    ])
    s.commit()
    r = year_summary(s, 2025)
    assert r.long_term_gains_eur == pytest.approx(1000)
    assert r.short_term_gains_eur == pytest.approx(1000)
    assert r.estimated_tax_eur == 95.00


def test_negative_ytd_does_not_enlarge_exemption():
    assert estimate_sale_tax(1000, BUY, SHORT_SELL, -100, 0, P).tax_eur == 95.00


def test_negative_long_term_ytd_does_not_enlarge_cap():
    # clamped: room 500,000, excess 1,000, taxable 500 -> 95.00 (unclamped would give 76.00)
    e = estimate_sale_tax(501_000, BUY, date(2026, 1, 2), 0, 0, P, ytd_long_term_gains_eur=-100)
    assert not e.exempt and e.tax_eur == 95.00


def test_prior_ytd_taxable_stacks_on_bracket_base():
    # prior taxable 500 pushes the base to threshold + 200, so all 1000 is taxed at 25%
    e = estimate_sale_tax(1000, BUY, SHORT_SELL, 1000, P.threshold_eur - 300, P)
    assert e.tax_eur == 250.00
