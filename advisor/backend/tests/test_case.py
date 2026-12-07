import numpy as np
import pandas as pd
import pytest

from app.advice.case import investment_case
from app.db import init_db
from app.models import Bucket, Instrument, SignalEvent


@pytest.fixture
def s():
    session = init_db("sqlite://")()
    yield session
    session.close()


def inst(s, id=1, **kw):
    fields = dict(symbol=f"I{id}", yahoo_symbol=f"I{id}", name="X", exchange="XETRA", currency="EUR",
                  type="etf", ucits=True, xtb_available=True, accumulating=True, ter=0.19, theme="world")
    i = Instrument(id=id, **{**fields, **kw})
    s.add(i)
    s.commit()
    return i


def prices(years: float, yearly: float, dip: float = 0.0) -> pd.Series:
    n = int(years * 252)
    idx = pd.bdate_range(end="2026-12-04", periods=n)
    v = 100 * (1 + yearly) ** (np.arange(n) / 252)
    if dip:
        v[n // 2:n // 2 + 60] *= 1 - dip
    return pd.Series(v, index=idx)


def test_plan_fund_is_a_long_term_holding_with_its_record_and_costs(s):
    i = inst(s)
    s.add(Bucket(key="world", name="World", target_pct=60, preferred_instrument_id=1))
    s.commit()
    c = investment_case(s, i, prices(8, 0.09, dip=0.3), {}, 50.0)
    assert c["headline"].startswith("A long-term holding")
    assert "thousands of companies" in c["what"]
    assert "It's in your plan: the World part, 60 % of each deposit." in c["for"]
    assert any("about 9 % a year" in r for r in c["for"])
    assert any("0.19 % a year (about 2 € per 1 000 €)" in r for r in c["for"])
    assert any("worst fall" in r and "−30 %" in r for r in c["against"])


def test_stock_reads_its_fundamentals_and_idea(s):
    i = inst(s, type="stock", theme="semiconductors", currency="USD", ter=None, accumulating=None)
    s.add(SignalEvent(detector="quality_dip", instrument_id=1, date=pd.Timestamp("2026-12-04").date(), score=86,
                      status="new", payload={"reasons": ["Down 30 % from its high."]}))
    s.commit()
    f = {"revenue_growth_yoy": 0.25, "operating_margin": 0.35, "free_cash_flow": 1e9, "pe_ttm": 55}
    c = investment_case(s, i, prices(5, 0.2), f, 70.0)
    assert c["headline"].startswith("A short-term opportunity") and c["idea_id"] is not None
    assert "chip company" in c["what"]
    pro, con = " ".join(c["for"]), " ".join(c["against"])
    assert "quality dip, score 86 of 100. Down 30 % from its high." in pro
    assert "sales rose 25 %" in pro and "35 cents" in pro and "more cash than it spends" in pro
    assert "Cheaper than usual" in pro
    assert "55 times" in con and "One company" in con and "Priced in USD" in con


def test_weak_idea_and_short_history_count_against(s):
    i = inst(s, type="stock", theme=None, ter=None)
    s.add(SignalEvent(detector="trend_breakout", instrument_id=1, date=pd.Timestamp("2026-12-04").date(), score=40,
                      status="new", payload={}))
    s.commit()
    c = investment_case(s, i, prices(1.5, 0.1), {}, 20.0)
    con = " ".join(c["against"])
    assert "scores only 40 of 100, below your 60 bar" in con
    assert "Only 1.4 years of price history" in con
    assert "No company figures" in con and "Pricier than usual" in con
    assert c["headline"].startswith("Nothing calls for buying") and c["idea_id"] is None


def test_unbuyable_funds_say_so_first(s):
    c = investment_case(s, inst(s, ucits=False), prices(5, 0.1), {}, None)
    assert c["headline"].startswith("You can't buy this one")
    c = investment_case(s, inst(s, id=2, xtb_available=False), prices(5, 0.1), {}, None)
    assert c["headline"].startswith("Not marked as available")


def test_theme_fund_and_empty_prices(s):
    c = investment_case(s, inst(s, theme="ai", ter=0.65), pd.Series(dtype=float), {}, None)
    assert c["headline"].startswith("A possible smaller long-term addition")
    assert any("0.65 % a year" in r for r in c["against"])
    assert any("theme fund" in r for r in c["against"])
