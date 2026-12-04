from datetime import date

import pandas as pd
import pytest
from sqlalchemy import func, select

from app.data.prices import last_price_date, refresh_prices
from app.data.sources import COLUMNS, SourceError, StooqPriceSource
from app.db import init_db
from app.models import Instrument, PriceDaily, SourceStatus


def frame(*days: date) -> pd.DataFrame:
    return pd.DataFrame(
        [{"date": d, "open": 1.0, "high": 2.0, "low": 0.5, "close": 1.5, "adj_close": 1.5, "volume": 10.0}
         for d in days],
        columns=COLUMNS,
    )


class FakeSource:
    def __init__(self, name="fake", df=None, fail=False, symbol="SYM"):
        self.name, self.df, self.fail, self.symbol = name, df, fail, symbol
        self.starts, self.calls = [], 0

    def symbol_for(self, instrument):
        return self.symbol

    def fetch_daily(self, symbol, start):
        self.calls += 1
        self.starts.append(start)
        if self.fail:
            raise SourceError("boom")
        return self.df if self.df is not None else frame()


def no_sleep(_seconds):
    pass


@pytest.fixture
def session():
    s = init_db("sqlite://")()
    s.add(Instrument(symbol="X", yahoo_symbol="X", name="X", exchange="E", currency="EUR", type="etf"))
    s.commit()
    return s


@pytest.fixture
def inst(session):
    return session.scalars(select(Instrument)).one()


def count(session):
    return session.scalar(select(func.count()).select_from(PriceDaily))


def test_backfill_when_empty_requests_full_history(session, inst):
    src = FakeSource(df=frame(date(2024, 1, 2), date(2024, 1, 3)))
    result = refresh_prices(session, inst, [src], sleep=no_sleep)
    assert src.starts == [None]
    assert result.rows_added == 2 and result.source_used == "fake" and result.error is None
    assert last_price_date(session, inst.id) == date(2024, 1, 3)
    assert session.get(SourceStatus, "fake").last_success is not None


def test_incremental_requests_with_10_day_overlap(session, inst):
    refresh_prices(session, inst, [FakeSource(df=frame(date(2024, 1, 2)))], sleep=no_sleep)
    src = FakeSource(df=frame(date(2024, 1, 3)))
    refresh_prices(session, inst, [src], sleep=no_sleep)
    assert src.starts == [date(2023, 12, 23)]


def test_falls_back_to_second_source(session, inst):
    sleeps = []
    first = FakeSource("fake1", fail=True)
    second = FakeSource("fake2", df=frame(date(2024, 1, 2)))
    result = refresh_prices(session, inst, [first, second], sleep=sleeps.append)
    assert result.source_used == "fake2" and result.rows_added == 1
    assert first.calls == 2 and sleeps == [2.0]
    assert session.get(SourceStatus, "fake1").last_failure is not None


def test_all_sources_fail_keeps_existing_rows_and_records_status(session, inst):
    refresh_prices(session, inst, [FakeSource(df=frame(date(2024, 1, 2)))], sleep=no_sleep)
    result = refresh_prices(
        session, inst, [FakeSource("a", fail=True), FakeSource("b", fail=True)], sleep=no_sleep
    )
    assert count(session) == 1
    assert result.error is not None and result.source_used is None
    assert session.get(SourceStatus, "b").last_error == "boom"


def test_upsert_does_not_duplicate_dates(session, inst):
    refresh_prices(session, inst, [FakeSource(df=frame(date(2024, 1, 2)))], sleep=no_sleep)
    result = refresh_prices(
        session, inst, [FakeSource(df=frame(date(2024, 1, 2), date(2024, 1, 3)))], sleep=no_sleep
    )
    assert count(session) == 2 and result.rows_added == 1


def test_source_without_symbol_is_skipped_not_failed(session, inst):
    skipped = FakeSource("nosym", symbol=None)
    ok = FakeSource("ok", df=frame(date(2024, 1, 2)))
    result = refresh_prices(session, inst, [skipped, ok], sleep=no_sleep)
    assert skipped.calls == 0 and session.get(SourceStatus, "nosym") is None
    assert result.source_used == "ok"


def test_stooq_csv_parse():
    text = "Date,Open,High,Low,Close,Volume\n2024-01-02,1,2,0.5,1.5,100\n2024-01-03,1,2,0.5,1.6,200\n"
    df = StooqPriceSource.parse_csv(text, date(2024, 1, 3))
    assert list(df.columns) == COLUMNS and len(df) == 1
    assert df.iloc[0]["close"] == 1.6 and df.iloc[0]["date"] == date(2024, 1, 3)
    assert StooqPriceSource.parse_csv("No data", None).empty


def test_empty_backfill_falls_back_and_records_no_data(session, inst):
    empty = FakeSource("empty")
    second = FakeSource("fake2", df=frame(date(2024, 1, 2)))
    result = refresh_prices(session, inst, [empty, second], sleep=no_sleep)
    assert result.source_used == "fake2" and result.rows_added == 1
    st = session.get(SourceStatus, "empty")
    assert st.last_error == "no data returned" and st.last_success is None


def test_empty_incremental_is_a_miss_and_falls_back(session, inst):
    refresh_prices(session, inst, [FakeSource(df=frame(date(2024, 1, 2)))], sleep=no_sleep)
    empty = FakeSource("e")
    result = refresh_prices(session, inst, [empty], sleep=no_sleep)
    assert result.source_used is None and result.error == "e: no data returned"
    st = session.get(SourceStatus, "e")
    assert st.last_error == "no data returned" and st.last_success is None
    second = FakeSource("fake2", df=frame(date(2024, 1, 3)))
    result = refresh_prices(session, inst, [FakeSource("e"), second], sleep=no_sleep)
    assert result.source_used == "fake2" and result.rows_added == 1


def test_upsert_updates_existing_row_values(session, inst):
    refresh_prices(session, inst, [FakeSource(df=frame(date(2024, 1, 2)))], sleep=no_sleep)
    df = frame(date(2024, 1, 2))
    df["adj_close"] = 1.497  # within the 0.5 % restatement tolerance
    src = FakeSource(df=df)
    result = refresh_prices(session, inst, [src], sleep=no_sleep)
    assert result.rows_added == 0 and src.starts == [date(2023, 12, 23)]
    assert session.get(PriceDaily, (inst.id, date(2024, 1, 2))).adj_close == 1.497


class SplitSource:
    """History restated by a 10:1 split: every price is now a tenth of what was stored."""
    name = "split"

    def __init__(self, days):
        self.days, self.starts = days, []

    def symbol_for(self, instrument):
        return "SYM"

    def fetch_daily(self, symbol, start):
        self.starts.append(start)
        days = [d for d in self.days if start is None or d >= start]
        return pd.DataFrame([{"date": d, "open": 10.0, "high": 10.0, "low": 10.0, "close": 10.0,
                              "adj_close": 10.0, "volume": 1000.0} for d in days], columns=COLUMNS)


def test_split_restatement_refetches_full_history(session, inst):
    days = list(pd.bdate_range("2024-01-02", periods=30).date)
    stored = pd.DataFrame([{"date": d, "open": 100.0, "high": 100.0, "low": 100.0, "close": 100.0,
                            "adj_close": 100.0, "volume": 100.0} for d in days[:25]], columns=COLUMNS)
    refresh_prices(session, inst, [FakeSource(df=stored)], sleep=no_sleep)
    src = SplitSource(days)
    result = refresh_prices(session, inst, [src], sleep=no_sleep)
    assert src.starts == [days[24] - pd.Timedelta(days=10), None]
    assert result.source_used == "split" and result.rows_added == 5 and result.error is None
    closes = session.scalars(select(PriceDaily.close).where(PriceDaily.instrument_id == inst.id)).all()
    assert len(closes) == 30 and set(closes) == {10.0}  # old pre-split rows replaced


def test_latest_bar_change_is_not_a_restatement(session, inst):
    days = [date(2024, 1, 2), date(2024, 1, 3), date(2024, 1, 4)]
    refresh_prices(session, inst, [FakeSource(df=frame(*days))], sleep=no_sleep)
    df = frame(*days)
    df.loc[df["date"] == days[-1], ["close", "adj_close"]] = 1.8  # intraday bar moved far beyond tolerance
    src = FakeSource(df=df)
    result = refresh_prices(session, inst, [src], sleep=no_sleep)
    assert src.calls == 1 and src.starts == [date(2023, 12, 25)]
    assert result.rows_added == 0 and result.error is None
    assert count(session) == 3
    assert session.get(PriceDaily, (inst.id, days[-1])).close == 1.8


def test_stooq_symbol_derivation():
    def mk(sym, cur, stooq=None):
        return Instrument(symbol=sym, yahoo_symbol=sym, stooq_symbol=stooq, name=sym, exchange="X",
                          currency=cur, type="stock")
    src = StooqPriceSource()
    assert src.symbol_for(mk("AAPL", "USD")) == "aapl.us"
    assert src.symbol_for(mk("VWCE.DE", "EUR")) == "vwce.de"
    assert src.symbol_for(mk("ASML.AS", "EUR")) is None
    assert src.symbol_for(mk("WTAI.AS", "USD")) is None
    assert src.symbol_for(mk("VUSA.L", "GBp")) is None
    assert src.symbol_for(mk("SHOP", "CAD")) is None  # no suffix but not USD: unknown venue
    assert src.symbol_for(mk("AAPL", "USD", stooq="AAPL.US")) == "AAPL.US"  # explicit wins
