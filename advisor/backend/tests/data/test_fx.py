from datetime import date
from pathlib import Path

import pandas as pd
import pytest

from app.data.fx import EcbFxSource, FxMissing, normalise_quote, refresh_fx, to_eur
from app.data.sources import SourceError
from app.db import init_db
from app.models import FxDaily, Instrument, SourceStatus

FIXTURE = Path(__file__).parent.parent / "fixtures" / "ecb.csv"


@pytest.fixture
def session():
    return init_db("sqlite://")()


def add_rate(session, currency, day, rate):
    session.add(FxDaily(currency=currency, date=day, eur_rate=rate))
    session.commit()


def test_to_eur_usd(session):
    add_rate(session, "USD", date(2024, 1, 5), 1.10)
    assert to_eur(session, 110.0, "USD", date(2024, 1, 5)) == pytest.approx(100.0)


def test_to_eur_eur_unchanged(session):
    assert to_eur(session, 42.0, "EUR", date(2024, 1, 5)) == 42.0


def test_to_eur_uses_previous_business_day(session):
    add_rate(session, "USD", date(2024, 1, 4), 1.00)
    add_rate(session, "USD", date(2024, 1, 5), 1.25)  # Friday
    assert to_eur(session, 125.0, "USD", date(2024, 1, 7)) == pytest.approx(100.0)  # Sunday


def test_to_eur_gbx_treated_as_gbp(session):
    add_rate(session, "GBP", date(2024, 1, 5), 0.8)
    assert to_eur(session, 8.0, "GBX", date(2024, 1, 5)) == pytest.approx(10.0)
    assert to_eur(session, 8.0, "GBp", date(2024, 1, 5)) == pytest.approx(10.0)


def test_to_eur_missing_rate_raises(session):
    add_rate(session, "USD", date(2024, 1, 5), 1.1)
    with pytest.raises(FxMissing):
        to_eur(session, 1.0, "USD", date(2024, 1, 4))
    with pytest.raises(FxMissing):
        to_eur(session, 1.0, "JPY", date(2024, 1, 5))


def test_normalise_pence():
    inst = Instrument(symbol="X", yahoo_symbol="X", name="X", exchange="LSE", currency="GBp",
                      quote_unit="minor", type="etf")
    assert normalise_quote(1234.0, inst) == pytest.approx(12.34)
    inst.quote_unit = "major"
    assert normalise_quote(1234.0, inst) == 1234.0


def test_parse_ecb_csv_fixture():
    df = EcbFxSource.parse_csv(FIXTURE.read_text(), None)
    assert list(df.columns) == ["currency", "date", "eur_rate"]
    assert len(df) == 6
    row = df[(df.currency == "USD") & (df.date == date(2024, 1, 5))].iloc[0]
    assert row.eur_rate == pytest.approx(1.0921)
    later = EcbFxSource.parse_csv(FIXTURE.read_text(), date(2024, 1, 8))
    assert set(later.date) == {date(2024, 1, 8)}


class FakeFx:
    name = "ecb"

    def __init__(self, df=None, fail=False):
        self.df, self.fail, self.starts = df, fail, []

    def fetch(self, start):
        self.starts.append(start)
        if self.fail:
            raise SourceError("down")
        return self.df


def test_refresh_fx_upserts_and_is_incremental(session):
    df = EcbFxSource.parse_csv(FIXTURE.read_text(), None)
    src = FakeFx(df)
    assert refresh_fx(session, src) == 6
    assert src.starts == [None]
    assert session.get(SourceStatus, "ecb").last_success is not None
    assert refresh_fx(session, src) == 0  # upsert, no duplicates
    assert src.starts[1] == date(2024, 1, 9)


def test_refresh_fx_failure_keeps_rows_and_records_status(session):
    add_rate(session, "USD", date(2024, 1, 5), 1.1)
    assert refresh_fx(session, FakeFx(fail=True)) == 0
    assert session.get(FxDaily, ("USD", date(2024, 1, 5))) is not None
    status = session.get(SourceStatus, "ecb")
    assert status.last_failure is not None and "down" in status.last_error


def test_ecb_fetch_url_with_start(monkeypatch):
    seen = {}

    class Resp:
        status_code = 200
        text = FIXTURE.read_text()

        def raise_for_status(self):
            pass

    def fake_get(url, **kw):
        seen["url"] = url
        return Resp()

    monkeypatch.setattr("app.data.fx.httpx.get", fake_get)
    df = EcbFxSource().fetch(date(2024, 1, 5))
    assert seen["url"].endswith("format=csvdata&startPeriod=2024-01-05")
    assert isinstance(df, pd.DataFrame)


def _http_status_error(code):
    import httpx
    req = httpx.Request("GET", "https://x")
    return httpx.HTTPStatusError("err", request=req, response=httpx.Response(code, request=req))


def test_ecb_fetch_404_is_empty_result(monkeypatch):
    class Resp:
        status_code = 404
        text = "No results found"

        def raise_for_status(self):
            raise _http_status_error(404)

    monkeypatch.setattr("app.data.fx.httpx.get", lambda url, **kw: Resp())
    df = EcbFxSource().fetch(date(2024, 1, 5))
    assert df.empty and list(df.columns) == ["currency", "date", "eur_rate"]


def test_ecb_fetch_404_without_start_is_still_an_error(monkeypatch):
    class Resp:
        status_code = 404
        text = ""

        def raise_for_status(self):
            raise _http_status_error(404)

    monkeypatch.setattr("app.data.fx.httpx.get", lambda url, **kw: Resp())
    with pytest.raises(SourceError):
        EcbFxSource().fetch(None)


def test_ecb_fetch_500_is_an_error(monkeypatch):
    class Resp:
        status_code = 500
        text = ""

        def raise_for_status(self):
            raise _http_status_error(500)

    monkeypatch.setattr("app.data.fx.httpx.get", lambda url, **kw: Resp())
    with pytest.raises(SourceError):
        EcbFxSource().fetch(date(2024, 1, 5))


def test_refresh_fx_empty_result_is_success(session):
    add_rate(session, "USD", date(2024, 1, 5), 1.1)
    empty = pd.DataFrame(columns=["currency", "date", "eur_rate"])
    assert refresh_fx(session, FakeFx(empty)) == 0
    status = session.get(SourceStatus, "ecb")
    assert status.last_success is not None and status.last_failure is None
