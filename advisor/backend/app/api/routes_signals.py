from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.advice.orders import PortfolioRoom, order_for, portfolio_room
from app.api.deps import get_session
from app.api.schemas import BacktestOut, InstrumentRef, SignalOut, SignalPatch
from app.models import Instrument, SignalEvent
from app.notify.policy import DETECTOR_LABELS
from app.signals.backtest import cached_backtest
from app.signals.detectors import REGISTRY

router = APIRouter()


def only_suggestable(query):
    """Drop events of instruments that are no longer available at XTB; portfolio-level events stay."""
    return query.outerjoin(Instrument, Instrument.id == SignalEvent.instrument_id).where(
        SignalEvent.instrument_id.is_(None) | Instrument.xtb_available.is_(True))


def signal_out(session: Session, event: SignalEvent, room: PortfolioRoom | None = None) -> SignalOut:
    inst = session.get(Instrument, event.instrument_id) if event.instrument_id else None
    return SignalOut(
        id=event.id, detector=event.detector,
        label=DETECTOR_LABELS.get(event.detector, event.detector),
        instrument=InstrumentRef(id=inst.id, symbol=inst.symbol, name=inst.name) if inst else None,
        date=event.date, score=event.score, status=event.status, payload=event.payload or {},
        order=order_for(session, event, room) if room is not None and event.status in ("new", "seen") else None,
    )


INSTRUMENT_HISTORY_LIMIT = 500


@router.get("/signals", response_model=list[SignalOut])
def list_signals(status: str | None = None, instrument_id: int | None = None, limit: int = 200,
                 session: Session = Depends(get_session)):
    if instrument_id is not None:
        # One instrument's history, whether or not it is available at XTB (history, not suggestions).
        q = select(SignalEvent).where(SignalEvent.instrument_id == instrument_id).order_by(
            SignalEvent.date.desc(), SignalEvent.id.desc()).limit(INSTRUMENT_HISTORY_LIMIT)
    else:
        q = only_suggestable(select(SignalEvent)).order_by(
            SignalEvent.date.desc(), SignalEvent.id.desc()).limit(limit)
    if status:
        q = q.where(SignalEvent.status == status)
    room = portfolio_room(session, date.today())
    return [signal_out(session, e, room) for e in session.scalars(q)]


@router.patch("/signals/{signal_id}", response_model=SignalOut)
def patch_signal(signal_id: int, body: SignalPatch, session: Session = Depends(get_session)):
    event = session.get(SignalEvent, signal_id)
    if event is None:
        raise HTTPException(404, "signal not found")
    event.status = body.status
    session.commit()
    return signal_out(session, event)


@router.get("/backtests", response_model=list[BacktestOut])
def backtests(session: Session = Depends(get_session)):
    """Cached results only; the worker computes them. Missing -> computed_at/signals null."""
    out = []
    for key in REGISTRY:
        label = DETECTOR_LABELS.get(key, key)
        cached = cached_backtest(session, key)
        if cached is None:
            out.append(BacktestOut(detector=key, label=label, signals=None, hit_rate={}, avg_return={},
                                   first_date=None, last_date=None, computed_at=None))
            continue
        computed_at, r = cached
        out.append(BacktestOut(
            detector=key, label=label, signals=r.signals,
            hit_rate={str(h): v for h, v in r.hit_rate.items()},
            avg_return={str(h): v for h, v in r.avg_return.items()},
            first_date=r.first_date, last_date=r.last_date, computed_at=computed_at,
        ))
    return out
