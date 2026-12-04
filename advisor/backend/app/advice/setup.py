"""The first-days checklist: what still needs doing before the advice can be trusted."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_setting
from app.models import Instrument, Setting, Trade

VERIFY_TAG = "verify-on-xtb"


def unchecked_instruments(session: Session) -> list[Instrument]:
    """Instruments whose XTB availability is still the starter list's guess."""
    return [i for i in session.scalars(select(Instrument).order_by(Instrument.type, Instrument.symbol))
            if VERIFY_TAG in (i.tags or [])]


def setup_status(session: Session) -> dict:
    unchecked = len(unchecked_instruments(session))
    has_trades = session.scalar(select(Trade.id).limit(1)) is not None
    steps = [
        {"key": "xtb", "done": unchecked == 0, "remaining": unchecked},
        {"key": "profile", "done": bool(get_setting(session, "setup_profile_confirmed"))},
        {"key": "notifications", "done": bool(get_setting(session, "setup_notifications_done"))},
        {"key": "holdings", "done": has_trades or bool(get_setting(session, "setup_holdings_done"))},
    ]
    return {
        "steps": steps,
        "complete": all(s["done"] for s in steps),
        "dismissed": bool(get_setting(session, "setup_dismissed")),
        "risk_profile": row.value if (row := session.get(Setting, "risk_profile")) is not None else None,
    }
