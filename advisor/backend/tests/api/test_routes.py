from datetime import date, datetime, timedelta

import pandas as pd
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.deps import get_price_source, get_session, get_session_factory, get_symbol_info, get_symbol_search
from app.api.main import app, mount_spa
from app.data.sources import SourceError
from app.db import init_db
from app.models import (FundamentalSnapshot, Instrument, PriceDaily, SignalEvent, SourceStatus,
                        Trade)
from app.seed.loader import apply_risk_profile, seed_universe

TODAY = date.today()


class FakeSource:
    name = "yahoo"

    def __init__(self, df=None, error=False):
        self.df, self.error = df, error

    def symbol_for(self, instrument):
        return instrument.yahoo_symbol

    def fetch_daily(self, symbol, start):
        if self.error:
            raise SourceError("yahoo: boom")
        if self.df is None:
            return pd.DataFrame(columns=["date", "open", "high", "low", "close", "adj_close", "volume"])
        return self.df


def _frame(n=30):
    days = [TODAY - timedelta(days=n - i) for i in range(n)]
    px = [100.0 + i for i in range(n)]
    return pd.DataFrame({"date": days, "open": px, "high": px, "low": px, "close": px,
                         "adj_close": px, "volume": [1000.0] * n})


@pytest.fixture
def factory():
    f = init_db("sqlite://")
    with f() as s:
        seed_universe(s)
        apply_risk_profile(s, "balanced")
        inst = s.query(Instrument).filter_by(symbol="VWCE.DE").one()
        for i in range(300):
            px = 100.0 + i * 0.1
            s.add(PriceDaily(instrument_id=inst.id, date=TODAY - timedelta(days=300 - i),
                             open=px, high=px, low=px, close=px, adj_close=px, volume=1000.0))
        s.commit()
    return f


@pytest.fixture
def client(factory):
    def _session():
        with factory() as s:
            yield s

    app.dependency_overrides[get_session] = _session
    app.dependency_overrides[get_session_factory] = lambda: factory
    app.dependency_overrides[get_price_source] = lambda: FakeSource(_frame())
    app.dependency_overrides[get_symbol_info] = lambda: (lambda sym: {})
    yield TestClient(app)
    app.dependency_overrides.clear()


def _vwce(factory):
    with factory() as s:
        return s.query(Instrument).filter_by(symbol="VWCE.DE").one().id


def _buy(client, iid, qty=10, price=100.0, d=None, **kw):
    return client.post("/api/trades", json={
        "date": (d or TODAY - timedelta(days=10)).isoformat(), "instrument_id": iid, "side": "buy",
        "qty": qty, "price": price, "currency": "EUR", **kw})


def _sell(client, iid, qty, price=1.0, d=None):
    return client.post("/api/trades", json={
        "date": (d or TODAY).isoformat(), "instrument_id": iid, "side": "sell", "qty": qty,
        "price": price, "currency": "EUR"})


def test_dashboard_happy_path(client, factory):
    iid = _vwce(factory)
    assert _buy(client, iid).status_code == 201
    with factory() as s:
        s.add(SignalEvent(detector="quality_dip", instrument_id=iid, date=TODAY, score=80, payload={}))
        s.commit()
    body = client.get("/api/dashboard").json()
    p = body["portfolio"]
    assert p["cost_eur"] == pytest.approx(1000.0)
    assert p["value_eur"] == pytest.approx(10 * (100.0 + 299 * 0.1))
    assert p["opportunity_cap_pct"] == 20 and p["cap_exceeded"] is False
    assert {a["bucket_key"] for a in p["allocation"]} == {"world", "nasdaq100", "tech"}
    assert body["top_ideas"][0]["label"] == "Quality dip"
    assert body["top_ideas"][0]["instrument"]["symbol"] == "VWCE.DE"
    assert body["data_as_of"] == (TODAY - timedelta(days=1)).isoformat()


def test_dashboard_reports_failed_source(client, factory):
    with factory() as s:
        s.add(SourceStatus(source="yahoo", last_failure=datetime(2026, 12, 1), last_error="boom"))
        s.add(SourceStatus(source="job:daily", last_success=datetime(2026, 12, 1)))
        s.commit()
    src = {x["source"]: x for x in client.get("/api/dashboard").json()["sources"]}
    assert src["yahoo"]["last_error"] == "boom" and src["yahoo"]["last_failure"] is not None
    assert "job:daily" in src


def test_dashboard_cap_exceeded(client, factory):
    iid = _vwce(factory)
    assert _buy(client, iid, bucket_tag="opportunity").status_code == 201
    p = client.get("/api/dashboard").json()["portfolio"]
    assert p["opportunity_pct"] == pytest.approx(100.0) and p["cap_exceeded"] is True


def test_deposit_plan(client):
    r = client.post("/api/deposit-plan", json={"amount_eur": 500})
    assert r.status_code == 200
    body = r.json()
    assert sum(line["amount_eur"] for line in body["lines"]) == pytest.approx(500)
    assert client.post("/api/deposit-plan", json={"amount_eur": 0}).status_code == 422


def test_instruments_list_filters_and_detail(client, factory):
    iid = _vwce(factory)
    with factory() as s:
        s.add(FundamentalSnapshot(instrument_id=iid, as_of=TODAY, metrics={"pe_ttm": 20}))
        s.commit()
    rows = client.get("/api/instruments", params={"q": "vwce"}).json()
    assert [r["symbol"] for r in rows] == ["VWCE.DE"]
    assert rows[0]["latest_price"] == pytest.approx(100.0 + 299 * 0.1)
    assert rows[0]["return_1y"] is not None and rows[0]["cheapness"] is not None
    assert all(r["type"] == "stock" for r in client.get("/api/instruments", params={"type": "stock"}).json())
    assert client.get("/api/instruments", params={"min_score": 50}).json() == []
    d = client.get(f"/api/instruments/{iid}").json()
    assert d["symbol"] == "VWCE.DE" and d["fundamentals"]["pe_ttm"] == 20
    assert "components" in d["cheapness"]
    assert client.get("/api/instruments/99999").status_code == 404


def test_prices_ranges_and_indicators(client, factory):
    iid = _vwce(factory)
    r = client.get(f"/api/instruments/{iid}/prices", params={"range": "1M"}).json()
    assert len(r) == 21
    assert r[0]["sma200"] is not None and r[0]["sma50"] is not None  # computed on full history
    assert r[0]["rsi14"] is not None
    assert len(client.get(f"/api/instruments/{iid}/prices", params={"range": "MAX"}).json()) == 300
    assert client.get(f"/api/instruments/{iid}/prices", params={"range": "bogus"}).status_code == 422
    nodata = next(i["id"] for i in client.get("/api/instruments").json() if i["id"] != iid)
    assert client.get(f"/api/instruments/{nodata}/prices").json() == []


def test_prices_nan_becomes_null(client, factory):
    with factory() as s:
        inst = s.query(Instrument).filter_by(symbol="SXR8.DE").one()
        for i in range(10):
            s.add(PriceDaily(instrument_id=inst.id, date=TODAY - timedelta(days=10 - i),
                             close=100.0 + i, volume=None))
        s.commit()
        iid = inst.id
    r = client.get(f"/api/instruments/{iid}/prices", params={"range": "MAX"}).json()
    assert len(r) == 10 and r[0]["sma200"] is None and r[0]["volume"] is None


def test_patch_instrument(client, factory):
    iid = _vwce(factory)
    r = client.patch(f"/api/instruments/{iid}", json={"on_watchlist": True, "theme": "x", "tags": ["a"]})
    assert r.status_code == 200
    d = r.json()
    assert d["on_watchlist"] is True and d["theme"] == "x" and d["tags"] == ["a"]
    assert client.patch(f"/api/instruments/{iid}", json={"theme": None}).json()["theme"] is None


def test_add_instrument(client, factory):
    app.dependency_overrides[get_symbol_info] = lambda: (
        lambda sym: {"quoteType": "ETF", "shortName": "Test ETF", "currency": "EUR", "exchange": "GER"})
    r = client.post("/api/instruments", json={"yahoo_symbol": "TEST.DE"})
    assert r.status_code == 201
    d = r.json()
    assert d["type"] == "etf" and d["ucits"] is False and d["xtb_available"] is False
    with factory() as s:
        n = s.query(PriceDaily).filter_by(instrument_id=d["id"]).count()
    assert n == 30
    assert client.post("/api/instruments", json={"yahoo_symbol": "TEST.DE"}).status_code == 409


def test_add_instrument_marks_ucits_from_the_fund_name(client):
    app.dependency_overrides[get_symbol_info] = lambda: (
        lambda sym: {"quoteType": "ETF", "longName": "Some Index UCITS ETF Acc", "currency": "EUR"})
    assert client.post("/api/instruments", json={"yahoo_symbol": "UCI.DE"}).json()["ucits"] is True


def _search_with(quotes):
    calls = []

    def search(q):
        calls.append(q)
        return quotes
    app.dependency_overrides[get_symbol_search] = lambda: search
    return calls


def test_search_lists_stocks_and_etfs_and_marks_known_ones(client, factory):
    calls = _search_with([
        {"symbol": "QQQ", "longname": "Invesco QQQ Trust", "exchDisp": "NASDAQ", "quoteType": "ETF"},
        {"symbol": "VWCE.DE", "longname": "Vanguard FTSE All-World UCITS ETF", "exchDisp": "XETRA", "quoteType": "ETF"},
        {"symbol": "ZZZQ", "shortname": "Zed Corp", "exchDisp": "NASDAQ", "quoteType": "EQUITY"},
        {"symbol": "^GSPC", "shortname": "S&P 500", "quoteType": "INDEX"},
        {"symbol": "ES=F", "shortname": "S&P futures", "quoteType": "FUTURE"},
        {"symbol": "7203.T", "shortname": "Toyota", "exchDisp": "Tokyo", "quoteType": "EQUITY"},
    ])
    r = client.get("/api/search", params={"q": "  vanguard "})
    assert r.status_code == 200 and calls == ["vanguard"]
    rows = r.json()
    # Indexes and futures can't be bought; the US-listed fund goes last.
    assert [x["symbol"] for x in rows] == ["VWCE.DE", "ZZZQ", "7203.T", "QQQ"]
    by = {x["symbol"]: x for x in rows}
    assert by["VWCE.DE"]["instrument_id"] == _vwce(factory) and by["VWCE.DE"]["listing"] == "europe"
    assert by["ZZZQ"] == {"symbol": "ZZZQ", "name": "Zed Corp", "exchange": "NASDAQ", "type": "stock",
                          "listing": "us", "instrument_id": None}
    assert by["7203.T"]["listing"] == "other" and by["QQQ"]["type"] == "etf"


def test_search_rejects_too_short_or_long_queries(client):
    calls = _search_with([])
    assert client.get("/api/search", params={"q": " a "}).status_code == 422
    assert client.get("/api/search", params={"q": "x" * 61}).status_code == 422
    assert calls == []


def test_search_reports_yahoo_outage_as_502(client):
    def broken(q):
        raise RuntimeError("timed out")
    app.dependency_overrides[get_symbol_search] = lambda: broken
    r = client.get("/api/search", params={"q": "nvidia"})
    assert r.status_code == 502 and "unavailable" in r.json()["detail"]


def test_add_instrument_without_data_is_422(client):
    app.dependency_overrides[get_price_source] = lambda: FakeSource(None)
    assert client.post("/api/instruments", json={"yahoo_symbol": "NOPE", "currency": "EUR"}).status_code == 422
    app.dependency_overrides[get_price_source] = lambda: FakeSource(error=True)
    assert client.post("/api/instruments", json={"yahoo_symbol": "NOPE", "currency": "EUR"}).status_code == 422


def test_signals_list_patch_backtests(client, factory):
    iid = _vwce(factory)
    with factory() as s:
        s.add(SignalEvent(detector="quality_dip", instrument_id=iid, date=TODAY - timedelta(days=2),
                          score=70, payload={"a": 1}))
        s.add(SignalEvent(detector="allocation_drift", instrument_id=None, date=TODAY, score=65, payload={}))
        s.commit()
    rows = client.get("/api/signals").json()
    assert [r["detector"] for r in rows] == ["allocation_drift", "quality_dip"]
    assert rows[0]["instrument"] is None and rows[0]["label"] == "Allocation drift"
    sid = rows[1]["id"]
    assert client.patch(f"/api/signals/{sid}", json={"status": "dismissed"}).json()["status"] == "dismissed"
    assert [r["detector"] for r in client.get("/api/signals", params={"status": "new"}).json()] == [
        "allocation_drift"]
    assert client.patch(f"/api/signals/{sid}", json={"status": "weird"}).status_code == 422
    assert client.patch("/api/signals/9999", json={"status": "seen"}).status_code == 404
    bt = client.get("/api/backtests").json()
    assert {b["detector"] for b in bt} >= {"quality_dip"}
    assert "hit_rate" in bt[0] and "signals" in bt[0]


def test_backtests_only_read_the_cache(client, factory):
    from app.models import Setting
    from app.signals.backtest import backtest_summary

    bt = client.get("/api/backtests").json()
    assert all(b["computed_at"] is None and b["signals"] is None for b in bt)
    with factory() as s:
        assert s.get(Setting, "backtest:quality_dip") is None  # GET did not compute
        backtest_summary(s, "quality_dip")
    row = next(b for b in client.get("/api/backtests").json() if b["detector"] == "quality_dip")
    assert row["computed_at"] is not None and row["signals"] is not None


def test_detector_param_change_invalidates_backtest_cache(client, factory):
    from app.models import Setting
    from app.signals.backtest import backtest_summary

    with factory() as s:
        backtest_summary(s, "quality_dip")
        backtest_summary(s, "trend_breakout")
    assert client.put("/api/settings", json={"notify_min_score": 70}).status_code == 200
    with factory() as s:
        assert s.get(Setting, "backtest:quality_dip") is not None  # unrelated key: cache kept
    assert client.put("/api/settings", json={"quality_dip_drawdown_pct": 20}).status_code == 200
    with factory() as s:
        assert s.get(Setting, "backtest:quality_dip") is not None  # unchanged value: cache kept
    assert client.put("/api/settings", json={"rsi_oversold": 25}).status_code == 200
    with factory() as s:
        assert s.get(Setting, "backtest:quality_dip") is None
        assert s.get(Setting, "backtest:trend_breakout") is None


def test_portfolio_trades_tax(client, factory):
    iid = _vwce(factory)
    _buy(client, iid, qty=10, price=100.0, d=TODAY - timedelta(days=400))
    h = client.get("/api/portfolio").json()[0]
    assert h["instrument"]["symbol"] == "VWCE.DE" and h["qty"] == 10
    assert h["lots"][0]["tax_free_date"] is not None
    assert _sell(client, iid, 4, price=120.0).status_code == 201
    t = client.get(f"/api/tax/{TODAY.year}").json()
    assert t["long_term_gains_eur"] == pytest.approx(80.0)
    assert client.post("/api/trades", json={
        "date": TODAY.isoformat(), "instrument_id": 99999, "side": "buy", "qty": 1, "price": 1,
        "currency": "EUR"}).status_code == 404


def test_portfolio_history_whole_and_per_instrument(client, factory):
    assert client.get("/api/portfolio/history").json() == {"points": [], "realised_eur": None}
    iid = _vwce(factory)
    _buy(client, iid, qty=10, price=100.0, d=TODAY - timedelta(days=10))
    _sell(client, iid, 4, price=120.0)
    whole = client.get("/api/portfolio/history").json()
    assert whole["points"] and whole["realised_eur"] == pytest.approx(80.0)
    assert set(whole["points"][-1]) == {"date", "value_eur", "invested_eur"}
    assert whole["points"][-1]["invested_eur"] == pytest.approx(600.0)
    assert client.get("/api/portfolio/history", params={"instrument_id": iid}).json() == whole
    assert client.get("/api/portfolio/history", params={"instrument_id": 99999}).status_code == 404


def test_actions_and_setup_endpoints(client, factory):
    acts = client.get("/api/actions").json()
    assert acts and acts[0]["kind"] in {"deposit", "stale"} and {"title", "detail", "link", "tone"} <= acts[0].keys()
    st = client.get("/api/setup").json()
    assert [x["key"] for x in st["steps"]] == ["xtb", "profile", "notifications", "holdings"]
    assert st["steps"][0]["remaining"] > 0 and st["dismissed"] is False
    assert client.put("/api/settings", json={"setup_profile_confirmed": True, "setup_dismissed": True}).status_code == 200
    st = client.get("/api/setup").json()
    assert st["steps"][1]["done"] is True and st["dismissed"] is True


def test_xtb_check_records_the_answer_and_clears_the_guess(client, factory):
    rows = client.get("/api/setup/xtb").json()
    assert rows and all(not r["checked"] for r in rows)
    iid = _vwce(factory)
    r = client.post(f"/api/setup/xtb/{iid}", json={"available": False}).json()
    assert r == {**r, "checked": True, "xtb_available": False}
    with factory() as s:
        inst = s.get(Instrument, iid)
        assert "verify-on-xtb" not in inst.tags and inst.xtb_available is False
    assert client.get("/api/setup").json()["steps"][0]["remaining"] == len(rows) - 1
    assert client.get("/api/setup/xtb").json()[-1]["id"] == iid  # checked ones go last
    assert client.post("/api/setup/xtb/99999", json={"available": True}).status_code == 404


def test_signals_carry_their_order(client, factory):
    iid = _vwce(factory)
    with factory() as s:
        s.add(SignalEvent(detector="quality_dip", instrument_id=iid, date=TODAY, score=80, status="new",
                          payload={"metrics": {"price": 100.0}, "stop": 92.0, "exit_target": 115.0}))
        s.commit()
    sig = next(x for x in client.get("/api/signals").json() if x["detector"] == "quality_dip")
    assert sig["order"]["side"] == "buy" and sig["order"]["stop_pct"] == pytest.approx(-8.0)


def test_trade_oversell_returns_422(client, factory):
    iid = _vwce(factory)
    _buy(client, iid, qty=1)
    r = _sell(client, iid, 5)
    assert r.status_code == 422 and "exceeds" in r.json()["detail"]


def test_missing_fx_degrades_per_holding(client, factory):
    from app.models import FxDaily

    iid = _vwce(factory)
    with factory() as s:
        usd = s.query(Instrument).filter_by(symbol="AAPL").one()
        for i in range(5):
            s.add(PriceDaily(instrument_id=usd.id, date=TODAY - timedelta(days=5 - i), close=200.0))
        s.commit()
        usd_id = usd.id
    assert _buy(client, iid, qty=10, price=100.0).status_code == 201
    r = client.post("/api/trades", json={
        "date": (TODAY - timedelta(days=3)).isoformat(), "instrument_id": usd_id, "side": "buy",
        "qty": 1, "price": 150, "currency": "USD"})
    assert r.status_code == 201  # write-time validation is quantity-only
    r = client.get("/api/portfolio")
    assert r.status_code == 200
    rows = {h["instrument"]["symbol"]: h for h in r.json()}
    assert rows["VWCE.DE"]["value_eur"] == pytest.approx(10 * (100.0 + 299 * 0.1))
    aapl = rows["AAPL"]
    assert aapl["value_eur"] is None and aapl["cost_eur"] is None and aapl["qty"] == 1
    assert aapl["lots"][0]["cost_per_unit_eur"] is None
    assert any(n.startswith("missing FX rate for USD on ") for n in aapl["notes"])
    d = client.get("/api/dashboard")
    assert d.status_code == 200
    p = d.json()["portfolio"]
    assert p["value_eur"] == pytest.approx(rows["VWCE.DE"]["value_eur"]) and p["cost_eur"] == pytest.approx(1000)
    assert any("missing FX rate for USD" in n for n in p["notes"])
    # a cost rate exists but none for the price date: only the value is missing
    with factory() as s:
        s.add(FxDaily(currency="USD", date=TODAY - timedelta(days=3), eur_rate=1.25))
        s.commit()
    aapl = {h["instrument"]["symbol"]: h for h in client.get("/api/portfolio").json()}["AAPL"]
    assert aapl["cost_eur"] == pytest.approx(120.0) and aapl["value_eur"] is not None  # rate carries forward


def test_delete_trade_and_oversell_guard(client, factory):
    iid = _vwce(factory)
    buy_id = _buy(client, iid, qty=10, d=TODAY - timedelta(days=20)).json()["id"]
    sell_id = _sell(client, iid, 5).json()["id"]
    r = client.delete(f"/api/trades/{buy_id}")
    assert r.status_code == 422
    with factory() as s:
        assert s.get(Trade, buy_id) is not None
    assert client.delete(f"/api/trades/{sell_id}").status_code == 204
    assert client.delete(f"/api/trades/{buy_id}").status_code == 204
    assert client.delete("/api/trades/9999").status_code == 404


def test_settings_get_put(client):
    s = client.get("/api/settings").json()
    assert s["min_order_eur"] == 25 and "ntfy_topic" in s
    r = client.put("/api/settings", json={"min_order_eur": 30, "tax_rate_low": 1, "ntfy_topic": "abc"})
    assert r.status_code == 200 and r.json()["min_order_eur"] == 30
    assert client.get("/api/settings").json()["ntfy_topic"] == "abc"


def test_settings_rejects_unknown_key(client):
    r = client.put("/api/settings", json={"min_order_eur": 30, "nonsense": 1})
    assert r.status_code == 422 and "nonsense" in str(r.json())
    assert client.get("/api/settings").json()["min_order_eur"] == 25  # nothing applied


def test_settings_rejects_wrong_type(client):
    assert client.put("/api/settings", json={"notify_pc": "yes"}).status_code == 422
    assert client.put("/api/settings", json={"min_order_eur": True}).status_code == 422
    assert client.put("/api/settings", json={"notify_detectors": [1]}).status_code == 422


def test_buckets_get_put(client):
    b = client.get("/api/buckets").json()
    assert {x["key"] for x in b} == {"world", "nasdaq100", "tech"}
    assert all("alternative_ids" in x for x in b)
    for x, pct in zip(b, (50, 30, 20)):
        x["target_pct"] = pct
    r = client.put("/api/buckets", json=b)
    assert r.status_code == 200
    assert {x["key"]: x["target_pct"] for x in r.json()} == {x["key"]: x["target_pct"] for x in b}


def test_buckets_must_sum_to_100(client):
    b = client.get("/api/buckets").json()
    b[0]["target_pct"] += 5
    assert client.put("/api/buckets", json=b).status_code == 422
    b[0]["target_pct"] -= 5
    b[0]["preferred_instrument_id"] = 99999
    assert client.put("/api/buckets", json=b).status_code == 422


def test_risk_profile(client):
    r = client.post("/api/settings/risk-profile", json={"profile": "growth"})
    assert r.status_code == 200
    assert client.get("/api/settings").json()["opportunity_cap_pct"] == 30
    assert {x["key"]: x["target_pct"] for x in client.get("/api/buckets").json()}["world"] == 40
    assert client.post("/api/settings/risk-profile", json={"profile": "wild"}).status_code == 422


def test_notify_test(client, monkeypatch):
    sent = []

    class Ch:
        key = "pc"

        def send(self, title, body, url):
            sent.append(title)

    monkeypatch.setattr("app.notify.policy.build_channels", lambda s: [Ch()])
    assert client.post("/api/notify/test", json={"channel": "pc"}).json() == {"ok": True}
    assert sent == ["Test notification"]
    assert client.post("/api/notify/test", json={"channel": "zzz"}).status_code == 422


def test_spa_fallback_and_api_404_stays_json(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>spa</html>")
    (dist / "assets" / "a.js").write_text("x")
    spa_app = FastAPI()
    mount_spa(spa_app, dist)
    c = TestClient(spa_app)
    assert c.get("/some/route").text == "<html>spa</html>"
    assert c.get("/assets/a.js").text == "x"
    r = c.get("/api/nope")
    assert r.status_code == 404 and r.json() == {"detail": "Not Found"}
    assert c.get("/%2e%2e/secret").text == "<html>spa</html>"


def test_list_trades_newest_first(client, factory):
    iid = _vwce(factory)
    _buy(client, iid, qty=10, d=TODAY - timedelta(days=20), note="first")
    _sell(client, iid, 2)
    rows = client.get("/api/trades").json()
    assert [r["side"] for r in rows] == ["sell", "buy"]
    assert rows[1]["instrument"]["symbol"] == "VWCE.DE" and rows[1]["note"] == "first"
    assert {"id", "date", "qty", "price", "fees", "fx_fee_eur", "currency", "bucket_tag", "signal_event_id",
            "target_price", "stop_price"} <= rows[0].keys()


def test_trade_keeps_its_conversion_fee(client, factory):
    iid = _vwce(factory)
    assert _buy(client, iid, qty=1, price=100.0, fx_fee_eur=0.5).status_code == 201
    assert client.get("/api/trades").json()[0]["fx_fee_eur"] == 0.5
    assert client.get("/api/portfolio").json()[0]["cost_eur"] == pytest.approx(100.5)
    assert _buy(client, iid, qty=1, price=100.0, fx_fee_eur=-1).status_code == 422


def test_list_trades_filters(client, factory):
    iid = _vwce(factory)
    other = next(i["id"] for i in client.get("/api/instruments").json() if i["id"] != iid)
    _buy(client, iid, d=date(2020, 5, 1))
    _buy(client, other, d=date(2021, 5, 1))
    assert [r["instrument"]["id"] for r in client.get("/api/trades", params={"instrument_id": other}).json()] == [other]
    assert [r["date"] for r in client.get("/api/trades", params={"year": 2020}).json()] == ["2020-05-01"]
    assert client.get("/api/trades", params={"year": 2019}).json() == []


def _signal(factory, iid, **kw):
    with factory() as s:
        s.add(SignalEvent(detector="quality_dip", instrument_id=iid, date=TODAY, score=80, payload={}, **kw))
        s.commit()


def test_signals_hide_instruments_not_available_at_xtb(client, factory):
    iid = _vwce(factory)
    _signal(factory, iid)
    _signal(factory, None)
    assert len(client.get("/api/signals").json()) == 2
    client.patch(f"/api/instruments/{iid}", json={"xtb_available": False})
    assert [r["instrument"] for r in client.get("/api/signals").json()] == [None]
    assert [r["instrument"] for r in client.get("/api/dashboard").json()["top_ideas"]] == [None]


def test_signals_for_one_instrument_include_unavailable_history(client, factory):
    iid = _vwce(factory)
    _signal(factory, iid)
    _signal(factory, iid, status="dismissed")
    _signal(factory, None)
    client.patch(f"/api/instruments/{iid}", json={"xtb_available": False})
    rows = client.get("/api/signals", params={"instrument_id": iid}).json()
    assert len(rows) == 2 and {r["instrument"]["id"] for r in rows} == {iid}
    assert [r["id"] for r in rows] == sorted((r["id"] for r in rows), reverse=True)  # newest first
    assert all(r["instrument"] is None for r in client.get("/api/signals").json())  # still hidden by default
    assert len(client.get("/api/signals", params={"instrument_id": iid, "status": "new"}).json()) == 1


def test_patch_cannot_make_non_ucits_etf_available(client, factory):
    iid = _vwce(factory)
    client.patch(f"/api/instruments/{iid}", json={"xtb_available": False})
    assert client.patch(f"/api/instruments/{iid}", json={"ucits": False}).status_code == 200
    r = client.patch(f"/api/instruments/{iid}", json={"xtb_available": True})
    assert r.status_code == 422 and "UCITS" in r.json()["detail"]
    # fixing both at once is fine; failed attempt changed nothing
    assert client.get(f"/api/instruments/{iid}").json()["xtb_available"] is False
    assert client.patch(f"/api/instruments/{iid}", json={"ucits": True, "xtb_available": True}).status_code == 200


def test_patch_ucits_false_on_available_etf_is_422(client, factory):
    iid = _vwce(factory)
    assert client.patch(f"/api/instruments/{iid}", json={"ucits": False}).status_code == 422


def test_added_etf_is_not_suggestable(client):
    app.dependency_overrides[get_symbol_info] = lambda: (
        lambda sym: {"quoteType": "ETF", "currency": "USD"})
    d = client.post("/api/instruments", json={"yahoo_symbol": "SPY"}).json()
    assert d["type"] == "etf" and d["ucits"] is False and d["xtb_available"] is False


@pytest.mark.parametrize("key,value", [
    ("allocation_balanced", {"world": 10}),
    ("allocation_balanced", {"world": 50, "nasdaq100": 30, "tech": 10}),
    ("allocation_balanced", {"world": 110, "nasdaq100": -10, "tech": 0}),
    ("notify_quiet_start", "garbage"),
    ("notify_quiet_end", "25:00"),
    ("tz", "Mars/Base"),
    ("notify_max_per_day", -1),
    ("notify_max_per_day", 1.5),
    ("intraday_interval_minutes", 0),
    ("rsi_period", 0),
    ("tax_rate_low", 19),
    ("opportunity_cap_pct", 150),
    ("notify_detectors", {"quality_dip": "yes"}),
    ("notify_detectors", {"made_up": True}),
])
def test_settings_per_key_validation_rejects(client, key, value):
    assert client.put("/api/settings", json={key: value}).status_code == 422


def test_settings_per_key_validation_accepts(client):
    r = client.put("/api/settings", json={
        "min_order_eur": 25.5, "notify_quiet_start": "22:30",
        "allocation_growth": {"world": 40.5, "nasdaq100": 34.5, "tech": 25},
        "notify_detectors": {"quality_dip": False}, "tax_rate_low": 0.2, "notify_max_per_day": 0})
    assert r.status_code == 200 and r.json()["min_order_eur"] == 25.5


def test_trade_bucket_tag_and_currency_validation(client, factory):
    iid = _vwce(factory)
    assert _buy(client, iid, bucket_tag="speculation").status_code == 422
    r = client.post("/api/trades", json={
        "date": TODAY.isoformat(), "instrument_id": iid, "side": "buy", "qty": 1, "price": 1,
        "currency": "USD"})
    assert r.status_code == 422 and "EUR" in r.json()["detail"]
    r = client.post("/api/trades", json={
        "date": TODAY.isoformat(), "instrument_id": iid, "side": "buy", "qty": 1, "price": 1,
        "currency": "eur"})
    assert r.status_code == 201 and r.json()["currency"] == "EUR"


def test_trade_currency_gbp_minor_spellings_equivalent(client, factory):
    with factory() as s:
        inst = s.query(Instrument).filter_by(symbol="SXR8.DE").one()
        inst.currency, inst.quote_unit = "GBp", "minor"
        s.commit()
        iid = inst.id
    base = {"date": TODAY.isoformat(), "instrument_id": iid, "side": "buy", "qty": 1, "price": 100}
    r = client.post("/api/trades", json={**base, "currency": "GBX"})
    assert r.status_code == 201 and r.json()["currency"] == "GBp"
    assert client.post("/api/trades", json={**base, "currency": "GBP"}).status_code == 422


def test_instruments_expose_last_price_date_and_stale_flag(client, factory):
    iid = _vwce(factory)
    with factory() as s:
        old = s.query(Instrument).filter_by(symbol="EUNL.DE").one()
        s.add(PriceDaily(instrument_id=old.id, date=TODAY - timedelta(days=8), close=50.0))
        s.commit()
        old_id = old.id
    rows = {r["id"]: r for r in client.get("/api/instruments").json()}
    assert rows[iid]["last_price_date"] == (TODAY - timedelta(days=1)).isoformat()
    assert rows[iid]["stale"] is False
    assert rows[old_id]["stale"] is True
    assert rows[old_id]["last_price_date"] == (TODAY - timedelta(days=8)).isoformat()
    no_data = next(r for r in rows.values() if r["last_price_date"] is None)
    assert no_data["stale"] is True
    detail = client.get(f"/api/instruments/{old_id}").json()
    assert detail["stale"] is True and detail["last_price_date"] == (TODAY - timedelta(days=8)).isoformat()
    assert client.get(f"/api/instruments/{iid}").json()["stale"] is False


def test_deposit_plan_notes_stale_prices(client, factory):
    body = client.post("/api/deposit-plan", json={"amount_eur": 1000}).json()
    chosen = {line["symbol"] for line in body["lines"]}
    assert "VWCE.DE" in chosen and len(chosen) > 1
    stale_notes = [n for n in body["notes"] if "stale" in n]
    assert not any("VWCE.DE" in n for n in stale_notes)  # fresh price: no note
    for sym in chosen - {"VWCE.DE"}:  # no prices stored for the others
        assert any(sym in n for n in stale_notes)


def test_refresh_endpoint_starts_background_update_and_guards(client, monkeypatch):
    from app.jobs import manual

    calls = []
    monkeypatch.setattr(manual, "start_refresh", lambda factory, **kw: calls.append(factory) or True)
    r = client.post("/api/refresh")
    assert r.status_code == 202 and r.json() == {"status": "started"}
    assert len(calls) == 1 and calls[0] is not None
    monkeypatch.setattr(manual, "start_refresh", lambda factory, **kw: False)
    r = client.post("/api/refresh")
    assert r.status_code == 409 and "already running" in r.json()["detail"]


def test_instrument_cheapness_uses_pe_history_and_shows_span(client, factory):
    iid = _vwce(factory)
    with factory() as s:
        for k in range(10):
            s.add(FundamentalSnapshot(instrument_id=iid, as_of=TODAY - timedelta(days=1000 - k * 100),
                                      metrics={"pe_ttm": 20.0 + k}))
        s.add(FundamentalSnapshot(instrument_id=iid, as_of=TODAY, metrics={"pe_ttm": 21.0}))
        s.commit()
    cheap = client.get(f"/api/instruments/{iid}").json()["cheapness"]
    assert "pe" in cheap["components"] and cheap["price_only"] is False
    assert cheap["pe_history"] == {"from": (TODAY - timedelta(days=1000)).isoformat(),
                                   "to": TODAY.isoformat(), "points": 11}
    row = next(r for r in client.get("/api/instruments").json() if r["id"] == iid)
    assert row["cheapness"] == pytest.approx(cheap["score"])
    plain = client.get(f"/api/instruments/{_other_id(factory)}").json()["cheapness"]
    assert plain["pe_history"] is None


def _other_id(factory):
    with factory() as s:
        return s.query(Instrument).filter_by(symbol="EUNL.DE").one().id


def test_deposit_cheapness_uses_pe_history(factory):
    from app.analytics.cheapness import cheapness_score
    from app.portfolio import splitter

    iid = _vwce(factory)
    with factory() as s:
        for k in range(10):
            s.add(FundamentalSnapshot(instrument_id=iid, as_of=TODAY - timedelta(days=1000 - k * 100),
                                      metrics={"pe_ttm": 20.0 + k}))
        s.add(FundamentalSnapshot(instrument_id=iid, as_of=TODAY, metrics={"pe_ttm": 15.0}))
        s.commit()
        score, _last = splitter._cheapness(s, iid)
        series = pd.Series([100.0 + i * 0.1 for i in range(300)],
                           index=pd.to_datetime([TODAY - timedelta(days=300 - i) for i in range(300)]))
        price_only = cheapness_score(series, None, 15.0).score
        assert score > price_only  # the P/E at its historic low adds a 100-point component


@pytest.mark.parametrize("key,value", [
    ("tz", "Europe/Prague"), ("daily_update_time", "21:00"), ("daily_update_days", "mon-sun"),
    ("intraday_interval_minutes", 15), ("intraday_start", "09:00"), ("intraday_end", "17:30"),
    ("intraday_days", "mon-sun"),
])
def test_schedule_settings_are_read_only(client, key, value):
    before = client.get("/api/settings").json()[key]
    r = client.put("/api/settings", json={key: value, "min_order_eur": 30})
    assert r.status_code == 422 and "not editable" in r.json()["detail"] and key in r.json()["detail"]
    after = client.get("/api/settings").json()
    assert after[key] == before and after["min_order_eur"] == 25  # nothing saved


def test_untrusted_host_header_is_rejected(client):
    assert client.get("/api/health", headers={"host": "evil.example"}).status_code == 400
    assert client.get("/api/health", headers={"host": "127.0.0.1:8000"}).status_code == 200
    assert client.get("/api/health", headers={"host": "localhost:5173"}).status_code == 200
