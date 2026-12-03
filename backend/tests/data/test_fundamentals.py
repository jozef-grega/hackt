from sqlalchemy import select

from app.data.fundamentals import refresh_fundamentals
from app.db import init_db
from app.models import FundamentalSnapshot, Instrument


def make(session, type_="stock"):
    inst = Instrument(symbol="AAA", yahoo_symbol="AAA", name="A", exchange="X", currency="USD", type=type_)
    session.add(inst)
    session.commit()
    return inst


def test_refresh_fundamentals_skips_etf():
    with init_db("sqlite://")() as s:
        inst = make(s, "etf")
        called = []
        refresh_fundamentals(s, inst, fetcher=lambda i: called.append(i) or {})
        assert called == []
        assert s.scalars(select(FundamentalSnapshot)).all() == []


def test_refresh_fundamentals_stores_missing_as_null():
    with init_db("sqlite://")() as s:
        inst = make(s)
        refresh_fundamentals(s, inst, fetcher=lambda i: {"pe_ttm": 15.0, "bogus": 1})
        snap = s.scalars(select(FundamentalSnapshot)).one()
        assert snap.metrics == {
            "pe_ttm": 15.0, "revenue_growth_yoy": None, "gross_margin": None,
            "operating_margin": None, "free_cash_flow": None, "market_cap": None,
        }
