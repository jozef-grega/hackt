import re
from datetime import date, datetime
from zoneinfo import ZoneInfo

from app.config import DEFAULTS
from app.db import init_db, set_setting
from app.models import Instrument, NotificationLog, SignalEvent
from app.notify.policy import dispatch, format_message, send_test, should_send

TZ = ZoneInfo("Europe/Bratislava")
NOON = datetime(2026, 12, 3, 12, 0, tzinfo=TZ)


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


def ev(s, score=80, detector="quality_dip", with_inst=True):
    e = SignalEvent(detector=detector, instrument_id=1 if with_inst else None, date=date(2026, 12, 3),
                    score=score, payload={"reasons": ["Buy €1,000 now"]})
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
    assert dispatch(s, events, [Fake("pc"), Fake("phone")], NOON) == 3
    assert dispatch(s, events, [Fake("pc")], NOON) == 0  # cap already used today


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
