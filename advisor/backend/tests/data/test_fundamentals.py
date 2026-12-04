from datetime import date

from sqlalchemy import select

from app.data.fundamentals import pe_history, refresh_fundamentals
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


def test_pe_history_from_stored_snapshots():
    with init_db("sqlite://")() as s:
        inst = make(s)
        for d, pe in ((date(2022, 1, 3), 20.0), (date(2023, 1, 2), -5.0), (date(2023, 6, 1), None),
                      (date(2024, 1, 2), 25.0), (date(2025, 1, 2), 30.0)):
            s.add(FundamentalSnapshot(instrument_id=inst.id, as_of=d, metrics={"pe_ttm": pe}))
        s.add(FundamentalSnapshot(instrument_id=inst.id, as_of=date(2025, 2, 1), metrics={}))
        s.commit()
        h = pe_history(s, inst.id)
        assert list(h.values) == [20.0, 25.0, 30.0]  # losses and gaps dropped
        assert h.index[0].date() == date(2022, 1, 3) and h.index[-1].date() == date(2025, 1, 2)
        assert list(pe_history(s, inst.id, as_of=date(2024, 6, 1)).values) == [20.0, 25.0]
        assert pe_history(s, 999) is None
