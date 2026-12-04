from __future__ import annotations

import secrets
from datetime import datetime, time, timedelta, timezone
from typing import Mapping
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import DEFAULTS
from app.db import get_setting, set_setting
from app.models import Instrument, NotificationLog, SignalEvent
from app.notify.channels import Channel, NtfyChannel, WindowsToastChannel

TZ = ZoneInfo("Europe/Bratislava")
# Events not yet notified (e.g. created during quiet hours) are retried by later dispatches.
PENDING_WINDOW = timedelta(hours=48)
MAX_FAILED_ATTEMPTS = 3  # counted as failed NotificationLog rows per event

DETECTOR_LABELS = {
    "quality_dip": "Quality dip",
    "trend_breakout": "Trend breakout",
    "oversold_quality": "Oversold quality",
    "valuation_low": "Valuation low",
    "tax_free_milestone": "Tax-free soon",
    "allocation_drift": "Allocation drift",
    "position_target_hit": "Target reached",
    "position_stop_hit": "Stop level hit",
}


def _local(now: datetime) -> datetime:
    if now.tzinfo is None:  # naive values are UTC, as stored in the DB
        now = now.replace(tzinfo=timezone.utc)
    return now.astimezone(TZ)


def format_message(event: SignalEvent, instrument: Instrument | None) -> tuple[str, str]:
    label = DETECTOR_LABELS.get(event.detector, event.detector)
    subject = instrument.symbol if instrument is not None else "Portfolio"
    # Privacy: never include payload/reasons (they contain amounts).
    return f"{subject}: {label}", f"Score {event.score:.0f} · open the app for details"


def _s(settings: Mapping, key: str):
    return settings[key] if key in settings else DEFAULTS[key]


def _hm(value: str) -> time:
    h, m = value.split(":")
    return time(int(h), int(m))


def _in_quiet(t: time, start: time, end: time) -> bool:
    if start <= end:
        return start <= t < end
    return t >= start or t < end


def should_send(event: SignalEvent, settings: Mapping, now: datetime, sent_today: int) -> bool:
    if not _s(settings, "notify_enabled"):
        return False
    if not _s(settings, "notify_detectors").get(event.detector, True):
        return False
    if event.score < _s(settings, "notify_min_score"):
        return False
    t = _local(now).time().replace(second=0, microsecond=0)
    if _in_quiet(t, _hm(_s(settings, "notify_quiet_start")), _hm(_s(settings, "notify_quiet_end"))):
        return False
    return sent_today < _s(settings, "notify_max_per_day")


def _settings_dict(session: Session) -> dict:
    return {k: get_setting(session, k) for k in DEFAULTS}


def _sent_today(session: Session, now: datetime) -> int:
    today = _local(now).date()
    rows = session.scalars(
        select(NotificationLog).where(NotificationLog.ok.is_(True), NotificationLog.signal_event_id.is_not(None))
    ).all()
    return len({r.signal_event_id for r in rows if _local(r.sent_at).date() == today})


def _log(session: Session, channel: Channel, event_id: int | None, title: str, ok: bool,
         error: str | None, now: datetime) -> None:
    sent_at = now.astimezone(timezone.utc).replace(tzinfo=None) if now.tzinfo else now
    session.add(NotificationLog(sent_at=sent_at, channel=channel.key, signal_event_id=event_id,
                                title=title, ok=ok, error=error))


def _try_send(session: Session, channel: Channel, event_id: int | None, title: str, body: str,
              url: str, now: datetime) -> bool:
    try:
        channel.send(title, body, url)
    except Exception as e:  # channel failures are logged, never raised
        err = str(e)
        topic = getattr(channel, "topic", None)
        if topic:  # the ntfy topic is a secret; httpx errors embed the URL
            err = err.replace(topic, "***")
        _log(session, channel, event_id, title, False, err, now)
        return False
    _log(session, channel, event_id, title, True, None, now)
    return True


def _enabled(settings: Mapping, channels: list[Channel]) -> list[Channel]:
    flags = {"pc": settings["notify_pc"], "phone": settings["notify_phone"]}
    return [c for c in channels if flags.get(c.key, False)]


def _utc_naive(now: datetime) -> datetime:
    return now.astimezone(timezone.utc).replace(tzinfo=None) if now.tzinfo else now


def _pending(session: Session, now: datetime) -> list[SignalEvent]:
    """Status 'new' events created within PENDING_WINDOW (sent/failed filtering happens in dispatch)."""
    return list(session.scalars(select(SignalEvent).where(
        SignalEvent.status == "new", SignalEvent.created_at >= _utc_naive(now) - PENDING_WINDOW)))


def dispatch(session: Session, events: list[SignalEvent], channels: list[Channel], now: datetime) -> int:
    """Send `events` plus every pending event (see `_pending`), best score first, within policy."""
    settings = _settings_dict(session)
    active = _enabled(settings, channels)
    base = str(settings["app_base_url"]).rstrip("/")
    sent_today = _sent_today(session, now)
    already = set(session.scalars(
        select(NotificationLog.signal_event_id).where(
            NotificationLog.ok.is_(True), NotificationLog.signal_event_id.is_not(None))
    ))
    failed = dict(session.execute(
        select(NotificationLog.signal_event_id, func.count()).where(
            NotificationLog.ok.is_(False), NotificationLog.signal_event_id.is_not(None))
        .group_by(NotificationLog.signal_event_id)
    ).all())
    candidates = {e.id: e for e in _pending(session, now)}
    candidates.update({e.id: e for e in events})
    dispatched = 0
    for event in sorted(candidates.values(), key=lambda e: e.score, reverse=True):
        if event.id in already or failed.get(event.id, 0) >= MAX_FAILED_ATTEMPTS:
            continue
        if not should_send(event, settings, now, sent_today):
            continue
        instrument = session.get(Instrument, event.instrument_id) if event.instrument_id else None
        title, body = format_message(event, instrument)
        results = [_try_send(session, ch, event.id, title, body, f"{base}/ideas?event={event.id}", now)
                   for ch in active]
        if any(results):
            sent_today += 1
            dispatched += 1
    session.commit()
    return dispatched


def _send_plain(session: Session, settings: Mapping, channels: list[Channel], title: str,
                body: str, now: datetime) -> int:
    url = str(settings["app_base_url"]).rstrip("/") + "/"
    n = sum(_try_send(session, ch, None, title, body, url, now) for ch in _enabled(settings, channels))
    session.commit()
    return n


def send_weekly_digest(session: Session, channels: list[Channel], now: datetime) -> int:
    settings = _settings_dict(session)
    if not settings["notify_weekly_digest"]:
        return 0
    since = _local(now).date() - timedelta(days=7)
    events = session.scalars(
        select(SignalEvent).where(SignalEvent.date > since).order_by(SignalEvent.score.desc()).limit(5)
    ).all()
    if not events:
        return 0
    names: list[str] = []
    for e in events:
        inst = session.get(Instrument, e.instrument_id) if e.instrument_id else None
        name = inst.symbol if inst else "Portfolio"
        if name not in names:
            names.append(name)
    return _send_plain(session, settings, channels, "Top ideas this week: " + ", ".join(names),
                       "Open the app for details", now)


def send_deposit_reminder(session: Session, channels: list[Channel], now: datetime) -> int:
    settings = _settings_dict(session)
    if not settings["notify_monthly_deposit_reminder"] or _local(now).day != 1:
        return 0
    return _send_plain(session, settings, channels, "Monthly reminder: plan your next deposit in the app",
                       "Open the app for details", now)


def _ntfy_topic(session: Session) -> str:
    topic = get_setting(session, "ntfy_topic")
    if not topic:
        topic = "advisor-" + secrets.token_urlsafe(15)[:20]
        set_setting(session, "ntfy_topic", topic)
        session.commit()
    return topic


def build_channels(session: Session) -> list[Channel]:
    return [WindowsToastChannel(), NtfyChannel(str(get_setting(session, "ntfy_server")), _ntfy_topic(session))]


def send_test(session: Session, channel_key: str) -> bool:
    channel = next((c for c in build_channels(session) if c.key == channel_key), None)
    if channel is None:
        raise ValueError(f"unknown channel {channel_key!r}")
    url = str(get_setting(session, "app_base_url"))
    ok = _try_send(session, channel, None, "Test notification", "Notifications are working",
                   url, datetime.now(timezone.utc))
    session.commit()
    return ok
