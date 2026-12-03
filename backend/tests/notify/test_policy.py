import re

import httpx
import respx
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.config import DEFAULTS
from app.db import init_db, set_setting
from app.models import Instrument, NotificationLog, SignalEvent
from app.notify.channels import NtfyChannel
from app.notify.policy import (dispatch, format_message, send_deposit_reminder, send_test,
                               send_weekly_digest, should_send)

TZ = ZoneInfo("Europe/Bratislava")
NOON = datetime(2026, 12, 3, 12, 0, tzinfo=TZ)
CREATED = datetime(2026, 12, 3, 9, 0)  # naive UTC, as stored


class Fake:
    def __init__(self, key, fail=False):
        self.key, self.fail, self.calls = key, fail, []

    def send(self, title, body, url):
        if self.fail:
            raise RuntimeError("boom")
        self.calls.append((title, body, url))


def make():
    s = init_db("sqlite://")()
    s.add(Instrument(symbol="SPY", yahoo_symbol="SPY", name="S", exchange="X", currency="EUR", type="etf"))
    s.commit()
    return s


def ev(s, score=80, detector="quality_dip", with_inst=True, created=CREATED, status="new"):
    e = SignalEvent(detector=detector, instrument_id=1 if with_inst else None, date=date(2026, 12, 3),
                    score=score, payload={"reasons": ["Buy €1,000 now"]}, created_at=created, status=status)
    s.add(e)
    s.commit()
    return e


def test_message_has_no_digits_except_score():
    s = make()
    e = ev(s, score=72.4)
    title, body = format_message(e, s.get(Instrument, 1))
    assert title == "SPY: Quality dip"
    assert "€" not in title + body
    assert "Score 72 " in body
    assert not re.search(r"\d", (title + body).replace("72", ""))
    assert format_message(ev(s, detector="allocation_drift", with_inst=False), None)[0] == "Portfolio: Allocation drift"


def test_quiet_hours_cross_midnight():
    s = make()
    e = ev(s)
    at = lambda h, m: datetime(2026, 12, 3, h, m, tzinfo=TZ)
    assert not should_send(e, DEFAULTS, at(23, 0), 0)
    assert not should_send(e, DEFAULTS, at(7, 0), 0)
    assert should_send(e, DEFAULTS, at(7, 31), 0)


def test_daily_cap():
    s = make()
    events = [ev(s, score=90 - i) for i in range(5)]
    pc, phone = Fake("pc"), Fake("phone")
    assert dispatch(s, events, [pc, phone], NOON) == 3  # two channels per event count once
    assert [c[0] for c in pc.calls] == ["SPY: Quality dip"] * 3
    more = [ev(s, score=70), ev(s, score=65)]
    later = Fake("pc")
    assert dispatch(s, more, [later], NOON) == 0 and later.calls == []  # cap used today
    tomorrow = Fake("pc")
    # the cap resets; yesterday's unsent events (87, 86) are still pending and outrank 70/65
    assert dispatch(s, more, [tomorrow], datetime(2026, 12, 4, 12, 0, tzinfo=TZ)) == 3
    sent = {e.id for e in events[3:]} | {more[0].id}
    assert {int(c[2].rsplit("=", 1)[1]) for c in tomorrow.calls} == sent


def test_disabled_detector_not_sent():
    s = make()
    set_setting(s, "notify_detectors", {"quality_dip": False})
    pc = Fake("pc")
    assert dispatch(s, [ev(s)], [pc], NOON) == 0 and pc.calls == []


def test_master_off_sends_nothing():
    s = make()
    set_setting(s, "notify_enabled", False)
    pc = Fake("pc")
    assert dispatch(s, [ev(s)], [pc], NOON) == 0 and pc.calls == []


def test_phone_off_pc_on_only_pc_called():
    s = make()
    set_setting(s, "notify_phone", False)
    pc, phone = Fake("pc"), Fake("phone")
    assert dispatch(s, [ev(s)], [pc, phone], NOON) == 1
    assert len(pc.calls) == 1 and phone.calls == []
    assert pc.calls[0][2] == "http://127.0.0.1:8000/ideas?event=1"


def test_channel_error_logged_not_raised():
    s = make()
    good = Fake("phone")
    dispatch(s, [ev(s)], [Fake("pc", fail=True), good], NOON)
    rows = {r.channel: r for r in s.query(NotificationLog).all()}
    assert rows["pc"].ok is False and rows["pc"].error == "boom"
    assert rows["phone"].ok is True and len(good.calls) == 1


def test_send_test_returns_ok_and_logs(monkeypatch):
    s = make()
    fake = Fake("pc")
    monkeypatch.setattr("app.notify.policy.build_channels", lambda session: [fake])
    assert send_test(s, "pc") is True
    assert fake.calls[0][:2] == ("Test notification", "Notifications are working")
    bad = Fake("pc", fail=True)
    monkeypatch.setattr("app.notify.policy.build_channels", lambda session: [bad])
    assert send_test(s, "pc") is False
    assert s.query(NotificationLog).order_by(NotificationLog.id.desc()).first().ok is False


def test_quiet_boundaries_exact():
    s = make()
    e = ev(s)
    at = lambda h, m: datetime(2026, 12, 3, h, m, tzinfo=TZ)
    assert not should_send(e, DEFAULTS, at(22, 0), 0)
    assert should_send(e, DEFAULTS, at(21, 59), 0)
    assert should_send(e, DEFAULTS, at(7, 30), 0)


def test_all_channels_fail_not_counted_and_next_still_sent():
    s = make()
    events = [ev(s, score=90), ev(s, score=80)]
    assert dispatch(s, events, [Fake("pc", fail=True)], NOON) == 0
    ok = Fake("pc")
    assert dispatch(s, events, [ok], NOON) == 2 and len(ok.calls) == 2


def test_partial_failure_counts_as_sent():
    s = make()
    assert dispatch(s, [ev(s)], [Fake("pc", fail=True), Fake("phone")], NOON) == 1


def test_already_sent_event_not_resent():
    s = make()
    e = ev(s)
    pc = Fake("pc")
    assert dispatch(s, [e], [pc], NOON) == 1
    assert dispatch(s, [e], [pc], NOON) == 0 and len(pc.calls) == 1


def test_weekly_digest():
    s = make()
    pc = Fake("pc")
    ev(s, score=90)
    assert send_weekly_digest(s, [pc], NOON) == 0 and pc.calls == []  # off by default
    set_setting(s, "notify_weekly_digest", True)
    ev(s, score=85)
    ev(s, score=70, detector="allocation_drift", with_inst=False)
    assert send_weekly_digest(s, [pc], NOON) == 1
    title, body, _ = pc.calls[0]
    assert title == "Top ideas this week: SPY, Portfolio"
    assert "€" not in title + body


def test_deposit_reminder():
    s = make()
    pc = Fake("pc")
    day1 = datetime(2026, 12, 1, 9, 0, tzinfo=TZ)
    assert send_deposit_reminder(s, [pc], day1) == 0  # off by default
    set_setting(s, "notify_monthly_deposit_reminder", True)
    assert send_deposit_reminder(s, [pc], NOON) == 0  # not day 1
    assert send_deposit_reminder(s, [pc], day1) == 1
    assert pc.calls[0][0] == "Monthly reminder: plan your next deposit in the app"


@respx.mock
def test_ntfy_topic_redacted_from_logged_error():
    s = make()
    respx.post("https://ntfy.sh/advisor-SECRET").mock(return_value=httpx.Response(500))
    dispatch(s, [ev(s)], [NtfyChannel("https://ntfy.sh", "advisor-SECRET")], NOON)
    row = s.query(NotificationLog).one()
    assert row.ok is False and "advisor-SECRET" not in row.error


LATE = datetime(2026, 12, 3, 22, 30, tzinfo=TZ)
LATE_UTC = datetime(2026, 12, 3, 21, 30)
MORNING = datetime(2026, 12, 4, 7, 35, tzinfo=TZ)


def test_event_created_in_quiet_hours_is_sent_next_morning():
    s = make()
    e = ev(s, created=LATE_UTC)
    pc = Fake("pc")
    assert dispatch(s, [e], [pc], LATE) == 0 and pc.calls == []
    assert dispatch(s, [], [pc], MORNING) == 1
    assert pc.calls[0][2].endswith(f"/ideas?event={e.id}")
    assert dispatch(s, [], [pc], MORNING) == 0  # sent once only


def test_pending_respects_policy_and_order():
    s = make()
    low = ev(s, score=50, created=LATE_UTC)  # below min score
    best = ev(s, score=95, created=LATE_UTC)
    seen = ev(s, score=99, created=LATE_UTC, status="seen")  # not new any more
    pc = Fake("pc")
    assert dispatch(s, [], [pc], MORNING) == 1
    ids = [int(c[2].rsplit("=", 1)[1]) for c in pc.calls]
    assert ids == [best.id] and low.id not in ids and seen.id not in ids


def test_pending_stops_after_three_failed_attempts():
    s = make()
    ev(s, created=LATE_UTC)
    for _ in range(3):
        assert dispatch(s, [], [Fake("pc", fail=True)], MORNING) == 0
    ok = Fake("pc")
    assert dispatch(s, [], [ok], MORNING) == 0 and ok.calls == []


def test_pending_older_than_48_hours_not_sent():
    s = make()
    ev(s, created=datetime(2026, 12, 2, 6, 0))  # > 48 h before MORNING (06:35 UTC on 12-04)
    fresh = ev(s, created=datetime(2026, 12, 2, 7, 0))
    pc = Fake("pc")
    assert dispatch(s, [], [pc], MORNING) == 1
    assert pc.calls[0][2].endswith(f"={fresh.id}")
