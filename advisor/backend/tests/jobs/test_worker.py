from datetime import date, datetime
from zoneinfo import ZoneInfo

import pandas as pd
import pytest
from sqlalchemy import select

from app.data.sources import SourceError
from app.db import init_db
from app.jobs import worker
from app.models import Bucket, Instrument, PriceDaily, SourceStatus, Trade

TZ = ZoneInfo("Europe/Bratislava")
TUESDAY = datetime(2026, 12, 1, 22, 30, tzinfo=TZ)
MONDAY = datetime(2026, 11, 30, 22, 30, tzinfo=TZ)


@pytest.fixture
def sf():
    return init_db("sqlite://")


class FailingPrices:
    name = "yahoo"

    def symbol_for(self, inst):
        return inst.yahoo_symbol

    def fetch_daily(self, symbol, start):
        raise SourceError("down")


class FakeFx:
    name = "ecb"

    def __init__(self):
        self.calls = 0

    def fetch(self, start):
        self.calls += 1
        return pd.DataFrame(columns=["currency", "date", "eur_rate"])


def add_inst(session, id_=1, symbol="TST", etf=False, watch=False):
    session.add(Instrument(id=id_, symbol=symbol, yahoo_symbol=symbol, name=symbol, exchange="X",
                           currency="EUR", type="etf" if etf else "stock", on_watchlist=watch))
    session.commit()


@pytest.fixture
def calls(monkeypatch):
    seen = {"evaluate": [], "monitor": 0, "dispatch": 0}

    def fake_evaluate(session, today, **kw):
        seen["evaluate"].append(kw)
        return []

    def fake_monitor(session, today, price_lookup):
        seen["monitor"] += 1
        return []

    def fake_dispatch(session, events, channels, now):
        seen["dispatch"] += 1
        return 0

    monkeypatch.setattr(worker, "evaluate_all", fake_evaluate)
    monkeypatch.setattr(worker, "monitor_positions", fake_monitor)
    monkeypatch.setattr(worker, "dispatch", fake_dispatch)
    monkeypatch.setattr(worker, "build_channels", lambda session: [])
    return seen


def test_daily_update_continues_after_price_failure(sf, calls):
    with sf() as s:
        add_inst(s)
    worker.daily_update(sf, TUESDAY, fx_source=FakeFx(), price_sources=[FailingPrices()],
                        sleep=lambda _s: None)
    assert len(calls["evaluate"]) == 1 and calls["monitor"] == 1 and calls["dispatch"] == 1
    with sf() as s:
        assert s.get(SourceStatus, "job:prices").last_failure is not None
        assert s.get(SourceStatus, "job:fx").last_success is not None
        assert s.get(SourceStatus, "job:signals").last_success is not None
        assert s.get(SourceStatus, "job:notify").last_success is not None


def test_daily_update_isolates_signal_failure(sf, calls, monkeypatch):
    def boom(session, today, **kw):
        raise RuntimeError("detector blew up")

    monkeypatch.setattr(worker, "evaluate_all", boom)
    worker.daily_update(sf, TUESDAY, fx_source=FakeFx(), price_sources=[], sleep=lambda _s: None)
    assert calls["monitor"] == 1 and calls["dispatch"] == 1
    with sf() as s:
        status = s.get(SourceStatus, "job:signals")
        assert status.last_failure is not None and "blew up" in status.last_error


def test_fundamentals_only_on_monday(sf, calls):
    fetched = []

    def fetcher(inst):
        fetched.append(inst.symbol)
        return {}

    with sf() as s:
        add_inst(s)
    for when in (TUESDAY, MONDAY):
        worker.daily_update(sf, when, fx_source=FakeFx(), price_sources=[], fundamentals_fetcher=fetcher)
        assert fetched == ([] if when is TUESDAY else ["TST"])


def test_scheduler_has_expected_jobs(sf):
    sched = worker.build_scheduler(sf)
    jobs = {j.id: j for j in sched.get_jobs()}
    assert set(jobs) == {"daily_update", "intraday_check", "weekly_backtest", "weekly_digest",
                         "deposit_reminder", "morning_dispatch", "backtest_refresh"}

    def fields(job):
        assert str(job.trigger.timezone) == "Europe/Bratislava"
        return {f.name: str(f) for f in job.trigger.fields}

    d = fields(jobs["daily_update"])
    assert (d["hour"], d["minute"], d["day_of_week"]) == ("22", "30", "mon-fri")
    i = fields(jobs["intraday_check"])
    assert (i["hour"], i["minute"], i["day_of_week"]) == ("15-22", "0,30", "mon-fri")
    b = fields(jobs["weekly_backtest"])
    assert (b["day_of_week"], b["hour"], b["minute"]) == ("sun", "10", "0")
    w = fields(jobs["weekly_digest"])
    assert (w["day_of_week"], w["hour"], w["minute"]) == ("sun", "18", "0")
    r = fields(jobs["deposit_reminder"])
    assert (r["day"], r["hour"], r["minute"]) == ("1", "9", "0")
    m = fields(jobs["morning_dispatch"])
    assert (m["day_of_week"], m["hour"], m["minute"]) == ("*", "7", "35")


def test_first_run_seeds_and_sets_profile(sf):
    assert worker.ensure_seeded(sf) is True
    with sf() as s:
        targets = {b.key: b.target_pct for b in s.scalars(select(Bucket))}
        assert targets == {"world": 60, "nasdaq100": 25, "tech": 15}
        assert s.scalars(select(Instrument)).first() is not None
    assert worker.ensure_seeded(sf) is False


def test_later_start_refreshes_seed_fields_but_keeps_owner_choices(sf):
    worker.ensure_seeded(sf)
    with sf() as s:
        world = s.scalar(select(Bucket).where(Bucket.key == "world"))
        world.target_pct = 70  # the owner's own split
        inst = s.scalar(select(Instrument).where(Instrument.symbol == "WTI2.DE"))
        inst.yahoo_symbol = "stale"  # a seed field from an older release
        s.commit()
    assert worker.ensure_seeded(sf) is False
    with sf() as s:
        assert s.scalar(select(Bucket).where(Bucket.key == "world")).target_pct == 70
        assert s.scalar(select(Instrument).where(Instrument.symbol == "WTI2.DE")).yahoo_symbol == "WTI2.DE"


def test_intraday_targets_watchlist_and_open_opportunity_positions(sf, calls):
    with sf() as s:
        add_inst(s, 1, "WATCH", watch=True)
        add_inst(s, 2, "OPP")
        add_inst(s, 3, "CORE")
        add_inst(s, 4, "OTHER")
        for iid, tag in ((2, "opportunity"), (3, "core")):
            s.add(Trade(date=date(2026, 11, 1), instrument_id=iid, side="buy", qty=1, price=10,
                        currency="EUR", bucket_tag=tag))
        s.commit()
    refreshed = []

    def fake_refresh(session, inst, sources, sleep=None):
        refreshed.append(inst.symbol)
        from app.data.prices import RefreshResult
        return RefreshResult(0, "yahoo", None)

    worker.intraday_check(sf, datetime(2026, 12, 1, 16, 0, tzinfo=TZ), price_sources=[],
                          refresh=fake_refresh)
    assert sorted(refreshed) == ["OPP", "WATCH"]
    assert [c["only_instrument_ids"] for c in calls["evaluate"]] == [{1, 2}]
    assert calls["monitor"] == 1 and calls["dispatch"] == 1


def test_intraday_skips_outside_window(sf, calls):
    for hour, minute in ((15, 0), (22, 30)):
        worker.intraday_check(sf, datetime(2026, 12, 1, hour, minute, tzinfo=TZ), price_sources=[])
    assert calls["evaluate"] == []


def test_latest_close_is_in_raw_listing_units(sf):
    with sf() as s:
        s.add(Instrument(id=1, symbol="UK", yahoo_symbol="UK", name="UK", exchange="LSE",
                         currency="GBp", quote_unit="minor", type="etf"))
        s.add(Instrument(id=2, symbol="NP", yahoo_symbol="NP", name="NP", exchange="X",
                         currency="EUR", type="etf"))
        for iid, d, c in ((1, date(2026, 11, 30), 1000.0), (1, date(2026, 12, 1), 1234.0),
                          (2, date(2026, 12, 1), 5.0)):
            s.add(PriceDaily(instrument_id=iid, date=d, close=c))
        s.commit()
        lookup = worker.make_price_lookup(s)
        assert lookup(1) == 1234.0  # pence, like the trade's target/stop
        assert lookup(2) == 5.0
        assert lookup(99) is None


class FakeChannel:
    key = "pc"

    def __init__(self):
        self.sent = []

    def send(self, title, body, url):
        self.sent.append((title, body, url))


def test_daily_update_real_signals_and_notify_path(sf, monkeypatch):
    from app.models import FundamentalSnapshot, NotificationLog
    from tests.signals.test_detectors import GOOD, dipped
    from tests.signals.test_engine import add_prices

    now = datetime(2026, 12, 1, 16, 0, tzinfo=TZ)  # outside quiet hours
    with sf() as s:
        add_inst(s)
        add_prices(s, 1, dipped(), now.date())
        s.add(FundamentalSnapshot(instrument_id=1, as_of=now.date(), metrics=GOOD))
        s.commit()
    channel = FakeChannel()
    monkeypatch.setattr(worker, "build_channels", lambda session: [channel])
    worker.daily_update(sf, now, fx_source=FakeFx(), price_sources=[], sleep=lambda _s: None)
    titles = [t for t, _b, _u in channel.sent]
    assert "TST: Quality dip" in titles
    with sf() as s:
        logs = list(s.scalars(select(NotificationLog)))
        assert len(logs) == len(titles) and all(r.ok and r.signal_event_id is not None for r in logs)
        assert s.get(SourceStatus, "job:notify").last_success is not None
        assert s.get(SourceStatus, "job:notify").last_failure is None


def test_intraday_window_boundaries_inclusive():
    for h, m, expected in ((15, 0, False), (15, 30, True), (22, 0, True), (22, 30, False)):
        assert worker._in_intraday_window(datetime(2026, 12, 1, h, m, tzinfo=TZ)) is expected


def test_nightly_ideas_are_sent_at_morning_dispatch(sf, monkeypatch):
    from app.models import FundamentalSnapshot, NotificationLog, SignalEvent
    from tests.signals.test_detectors import GOOD, dipped
    from tests.signals.test_engine import add_prices

    with sf() as s:
        add_inst(s)
        add_prices(s, 1, dipped(), TUESDAY.date())
        s.add(FundamentalSnapshot(instrument_id=1, as_of=TUESDAY.date(), metrics=GOOD))
        s.commit()
    channel = FakeChannel()
    monkeypatch.setattr(worker, "build_channels", lambda session: [channel])
    worker.daily_update(sf, TUESDAY, fx_source=FakeFx(), price_sources=[], sleep=lambda _s: None)
    assert channel.sent == []  # 22:30 is inside the quiet hours
    with sf() as s:
        events = list(s.scalars(select(SignalEvent)))
        assert events
        for e in events:  # created by the 22:30 run (naive UTC)
            e.created_at = datetime(2026, 12, 1, 21, 30)
        s.commit()
    worker.morning_dispatch(sf, datetime(2026, 12, 2, 7, 35, tzinfo=TZ))
    assert "TST: Quality dip" in [t for t, _b, _u in channel.sent]
    with sf() as s:
        assert all(r.ok for r in s.scalars(select(NotificationLog)))
        assert s.get(SourceStatus, "job:notify").last_success is not None


def test_refresh_missing_backtests_computes_only_missing(sf, monkeypatch):
    computed = []
    monkeypatch.setattr(worker, "cached_backtest",
                        lambda s, key: None if key == "valuation_low" else ("cached", None))
    monkeypatch.setattr(worker, "backtest_summary",
                        lambda s, key, force=False: computed.append((key, force)))
    worker.refresh_missing_backtests(sf)
    assert computed == [("valuation_low", True)]


def test_startup_first_run_backfills_then_forces_backtests(sf, monkeypatch):
    monkeypatch.delenv("ADVISOR_SKIP_FIRST_RUN", raising=False)
    order = []
    monkeypatch.setattr(worker, "daily_update", lambda f, now, **kw: order.append(("daily", kw)))
    monkeypatch.setattr(worker, "weekly_backtest", lambda f: order.append(("backtests", {})))
    assert worker.startup(sf, TUESDAY) == "first_run"
    assert order == [("daily", {"fundamentals": True}), ("backtests", {})]


def _prices_ok(sf, when_utc):
    with sf() as s:
        s.add(SourceStatus(source="job:prices", last_success=when_utc))
        s.commit()


@pytest.mark.parametrize("now, last_ok_utc, expected", [
    # Wednesday 08:00: the last slot was Tuesday 22:30 local (21:30 UTC)
    (datetime(2026, 12, 2, 8, 0, tzinfo=TZ), datetime(2026, 12, 1, 21, 40), False),
    (datetime(2026, 12, 2, 8, 0, tzinfo=TZ), datetime(2026, 12, 1, 21, 0), True),
    # Tuesday 22:29: the slot not yet reached today, so Monday 22:30 counts
    (datetime(2026, 12, 1, 22, 29, tzinfo=TZ), datetime(2026, 11, 30, 21, 45), False),
    # Sunday: the last slot was Friday 22:30
    (datetime(2026, 12, 6, 12, 0, tzinfo=TZ), datetime(2026, 12, 4, 21, 35), False),
    (datetime(2026, 12, 6, 12, 0, tzinfo=TZ), datetime(2026, 12, 4, 12, 0), True),
    (datetime(2026, 12, 6, 12, 0, tzinfo=TZ), None, True),
])
def test_needs_catchup(sf, now, last_ok_utc, expected):
    if last_ok_utc is not None:
        _prices_ok(sf, last_ok_utc)
    with sf() as s:
        assert worker.needs_catchup(s, now) is expected


def test_last_daily_slot():
    assert worker.last_daily_slot(datetime(2026, 12, 7, 9, 0, tzinfo=TZ)) == datetime(2026, 12, 4, 22, 30, tzinfo=TZ)
    assert worker.last_daily_slot(datetime(2026, 12, 1, 22, 30, tzinfo=TZ)) == datetime(2026, 12, 1, 22, 30, tzinfo=TZ)


def test_startup_catches_up_missed_daily_update(sf, monkeypatch):
    monkeypatch.delenv("ADVISOR_SKIP_FIRST_RUN", raising=False)
    worker.ensure_seeded(sf)  # not a first run
    ran = []
    monkeypatch.setattr(worker, "daily_update", lambda f, now, **kw: ran.append(now))
    _prices_ok(sf, datetime(2026, 11, 30, 21, 40))  # Monday's run; Tuesday's was missed
    wed = datetime(2026, 12, 2, 8, 0, tzinfo=TZ)
    assert worker.startup(sf, wed) == "catch_up" and ran == [wed]


def test_startup_without_missed_run_does_nothing(sf, monkeypatch):
    monkeypatch.delenv("ADVISOR_SKIP_FIRST_RUN", raising=False)
    worker.ensure_seeded(sf)
    monkeypatch.setattr(worker, "daily_update", lambda f, now, **kw: pytest.fail("must not run"))
    _prices_ok(sf, datetime(2026, 12, 1, 21, 40))
    assert worker.startup(sf, datetime(2026, 12, 2, 8, 0, tzinfo=TZ)) is None


def test_intraday_prices_do_not_count_as_the_daily_update(sf, calls):
    worker.intraday_check(sf, datetime(2026, 12, 1, 16, 0, tzinfo=TZ), price_sources=[])
    with sf() as s:
        assert s.get(SourceStatus, "job:prices") is None
        assert s.get(SourceStatus, "job:intraday_prices").last_success is not None
