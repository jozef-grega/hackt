from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.advice.actions import actions
from app.advice.setup import VERIFY_TAG, setup_status
from app.api.deps import get_session
from app.models import Instrument

router = APIRouter()


@router.get("/actions")
def get_actions(session: Session = Depends(get_session)) -> list[dict]:
    """What to do now: ranked, plain-language items for the Dashboard."""
    return actions(session, date.today())


@router.get("/setup")
def get_setup(session: Session = Depends(get_session)) -> dict:
    return setup_status(session)


class XtbCheckRow(BaseModel):
    id: int
    symbol: str
    name: str
    type: str
    exchange: str
    currency: str
    xtb_available: bool
    checked: bool


class XtbCheckIn(BaseModel):
    available: bool


def _row(i: Instrument) -> XtbCheckRow:
    return XtbCheckRow(id=i.id, symbol=i.symbol, name=i.name, type=i.type, exchange=i.exchange or "",
                       currency=i.currency, xtb_available=i.xtb_available, checked=VERIFY_TAG not in (i.tags or []))


@router.get("/setup/xtb", response_model=list[XtbCheckRow])
def xtb_list(session: Session = Depends(get_session)):
    """Every instrument with whether you've confirmed it on XTB yet; unchecked first."""
    rows = [_row(i) for i in session.scalars(select(Instrument).order_by(Instrument.type, Instrument.symbol))]
    return sorted(rows, key=lambda r: r.checked)


@router.post("/setup/xtb/{instrument_id}", response_model=XtbCheckRow)
def xtb_check(instrument_id: int, body: XtbCheckIn, session: Session = Depends(get_session)):
    """You looked it up on XTB: record whether it's there, and that it's been checked."""
    inst = session.get(Instrument, instrument_id)
    if inst is None:
        raise HTTPException(404, "instrument not found")
    inst.xtb_available = body.available
    inst.tags = [t for t in (inst.tags or []) if t != VERIFY_TAG]
    session.commit()
    return _row(inst)
