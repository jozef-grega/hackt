""""What to do now": the few things worth your attention today, most important first, in plain words."""
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.advice.orders import BUY_DETECTORS, SELL_DETECTORS, order_for, portfolio_room
from app.api.routes_settings import effective_settings
from app.models import Instrument, PriceDaily, SignalEvent, Trade
from app.notify.policy import DETECTOR_LABELS

OPEN = ("new", "seen")
IDEA_DAYS = 7  # an idea older than this is no longer "now"
DEPOSIT_GAP_DAYS = 30  # suggest planning a deposit when no long-term buy for this long
STALE_DAYS = 4  # prices older than this (a long weekend is 3 days) need a refresh

# Ranks: lower comes first.
SELL, WARN, IDEAS, DEPOSIT, HOLD, OK = 10, 20, 30, 40, 50, 90


def _eur(v: float) -> str:
    return f"{v:,.0f} €".replace(",", " ")


def _symbol(session: Session, event: SignalEvent) -> str:
    inst = session.get(Instrument, event.instrument_id) if event.instrument_id else None
    return inst.symbol if inst else "Portfolio"


def actions(session: Session, today: date) -> list[dict]:
    out: list[dict] = []
    room = portfolio_room(session, today)
    settings = effective_settings(session)

    def add(rank: int, tone: str, kind: str, title: str, detail: str | None, link: str, signal_id: int | None = None):
        out.append({"rank": rank, "tone": tone, "kind": kind, "title": title, "detail": detail, "link": link,
                    "signal_id": signal_id})

    open_events = list(session.scalars(
        select(SignalEvent).outerjoin(Instrument, Instrument.id == SignalEvent.instrument_id)
        .where(SignalEvent.status.in_(OPEN))
        .where(SignalEvent.instrument_id.is_(None) | Instrument.xtb_available.is_(True))
        .order_by(SignalEvent.score.desc(), SignalEvent.date.desc())))

    # 1. Your short-term positions that reached their target or stop: act on these first.
    for e in open_events:
        if e.detector not in SELL_DETECTORS:
            continue
        sym = _symbol(session, e)
        order = order_for(session, e, room)
        gain = (e.payload or {}).get("unrealised_gain_eur")
        hit = "reached your target" if e.detector == "position_target_hit" else "fell to your stop"
        detail = order["text"] if order else None
        if isinstance(gain, (int, float)):
            detail = f"{detail + '. ' if detail else ''}Gain so far {'+' if gain >= 0 else ''}{_eur(gain)}"
        add(SELL, "urgent", "sell", f"Sell alert: {sym} {hit}", detail, f"/ideas?event={e.id}", e.id)

    # 2. Warnings about the plan itself.
    latest = session.scalar(select(func.max(PriceDaily.date)))
    if latest is None or latest < today - timedelta(days=STALE_DAYS):
        add(WARN, "warn", "stale", "Prices are out of date",
            "Ideas and plans use old prices. Refresh the data from the Dashboard's Data sources.", "/#sources")
    if room.value_eur > 0 and room.opportunity_eur / room.value_eur * 100 > room.cap_pct:
        share = room.opportunity_eur / room.value_eur * 100
        add(WARN, "warn", "cap", f"Short-term positions are {share:.0f} % of your portfolio",
            f"Above your {room.cap_pct:g} % limit. Consider selling one before buying another.", "/portfolio")

    # 3. Fresh buy ideas strong enough to be worth a look.
    min_score = float(settings["notify_min_score"])
    strong: list[SignalEvent] = []
    seen: set[int | None] = set()
    for e in open_events:  # highest score first, so each instrument keeps its best idea
        if (e.detector in BUY_DETECTORS and e.status == "new" and e.score >= min_score
                and e.date >= today - timedelta(days=IDEA_DAYS) and e.instrument_id not in seen):
            seen.add(e.instrument_id)
            strong.append(e)
    if strong:
        best = strong[0]
        label = DETECTOR_LABELS.get(best.detector, best.detector).lower()
        title = (f"1 strong idea worth a look" if len(strong) == 1 else f"{len(strong)} strong ideas worth a look")
        add(IDEAS, "action", "ideas", title,
            f"Best: {_symbol(session, best)}, {label} (score {best.score:.0f} of 100).", f"/ideas?event={best.id}",
            best.id)

    # 4. A deposit, if nothing long-term was bought for a while; drift says where it would go.
    last_core = session.scalar(select(func.max(Trade.date)).where(Trade.side == "buy", Trade.bucket_tag == "core"))
    if last_core is None or last_core < today - timedelta(days=DEPOSIT_GAP_DAYS):
        drift = next((e for e in open_events if e.detector == "allocation_drift"), None)
        detail = ("Your first deposit is split by your target allocation."
                  if last_core is None else "No long-term buy in the last month.")
        if drift is not None and (drift.payload or {}).get("reasons"):
            detail = f"{drift.payload['reasons'][0]} The plan puts new money where it's missing."
        add(DEPOSIT, "action", "deposit", "Have money to invest? Plan your deposit", detail, "/#deposit-planner")

    # 5. Lots about to turn tax-free: worth holding a little longer.
    for e in open_events:
        if e.detector != "tax_free_milestone":
            continue
        days = (e.payload or {}).get("metrics", {}).get("days_to_tax_free")
        when = f"in {int(days)} days" if isinstance(days, (int, float)) else "soon"
        add(HOLD, "info", "tax_free", f"Hold {_symbol(session, e)} a little longer: tax-free {when}",
            "Selling before then would be taxed; after, gains are tax-free up to the yearly cap.",
            f"/ideas?event={e.id}", e.id)

    if not any(a["tone"] in ("urgent", "warn", "action") for a in out):
        add(OK, "ok", "ok", "Nothing urgent. Your plan is on track.",
            "You'll get a notification when something needs you.", "/portfolio")
    out.sort(key=lambda a: a["rank"])
    return out
