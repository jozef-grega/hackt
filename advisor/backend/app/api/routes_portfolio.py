from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import (DepositIn, DepositPlanOut, HistoryPointOut, HoldingOut, InstrumentRef, LotOut,
                             PortfolioHistoryOut, TaxOut, TradeDetail, TradeOut)
from app.api.deps import get_session
from app.models import Instrument, Trade
from app.portfolio.history import portfolio_history
from app.portfolio.lots import TradeIn, add_trade, delete_trade, holdings, tax_free_date
from app.portfolio.splitter import plan_deposit_for
from app.portfolio.tax import year_summary

router = APIRouter()


def _canon(currency: str) -> str:
    return "GBX" if currency in ("GBp", "GBX") else currency


@router.post("/deposit-plan", response_model=DepositPlanOut)
def deposit_plan(body: DepositIn, session: Session = Depends(get_session)):
    return plan_deposit_for(session, body.amount_eur)


@router.get("/portfolio", response_model=list[HoldingOut])
def get_portfolio(session: Session = Depends(get_session)):
    return [
        HoldingOut(
            instrument=InstrumentRef(id=h.instrument.id, symbol=h.instrument.symbol, name=h.instrument.name),
            qty=h.qty, cost_eur=h.cost_eur, value_eur=h.value_eur, unrealised_eur=h.unrealised_eur,
            bucket_tag=h.bucket_tag, next_tax_free_date=h.next_tax_free_date,
            days_to_tax_free=h.days_to_tax_free, notes=h.notes,
            lots=[LotOut(trade_id=lot.trade_id, buy_date=lot.buy_date, qty_open=lot.qty_open,
                         cost_per_unit_eur=lot.cost_per_unit_eur, bucket_tag=lot.bucket_tag,
                         tax_free_date=tax_free_date(lot.buy_date)) for lot in h.lots],
        )
        for h in holdings(session, date.today())
    ]


@router.get("/portfolio/history", response_model=PortfolioHistoryOut)
def get_portfolio_history(instrument_id: int | None = None, session: Session = Depends(get_session)):
    """Daily value against invested money since the first trade; one instrument's position when given."""
    if instrument_id is not None and session.get(Instrument, instrument_id) is None:
        raise HTTPException(404, "instrument not found")
    h = portfolio_history(session, date.today(), instrument_id)
    return PortfolioHistoryOut(
        points=[HistoryPointOut(date=p.date, value_eur=p.value_eur, invested_eur=p.invested_eur) for p in h.points],
        realised_eur=h.realised_eur)


@router.get("/trades", response_model=list[TradeDetail])
def list_trades(instrument_id: int | None = None, year: int | None = None,
                session: Session = Depends(get_session)):
    q = select(Trade).order_by(Trade.date.desc(), Trade.id.desc())
    if instrument_id is not None:
        q = q.where(Trade.instrument_id == instrument_id)
    if year is not None:
        q = q.where(Trade.date >= date(year, 1, 1), Trade.date <= date(year, 12, 31))
    out = []
    for t in session.scalars(q):
        inst = session.get(Instrument, t.instrument_id)
        out.append(TradeDetail(
            id=t.id, date=t.date, instrument=InstrumentRef(id=inst.id, symbol=inst.symbol, name=inst.name),
            side=t.side, qty=t.qty, price=t.price, fees=t.fees, fx_fee_eur=t.fx_fee_eur or 0.0, currency=t.currency,
            bucket_tag=t.bucket_tag, signal_event_id=t.signal_event_id, target_price=t.target_price,
            stop_price=t.stop_price, note=t.note))
    return out


@router.post("/trades", response_model=TradeOut, status_code=201)
def post_trade(body: TradeIn, session: Session = Depends(get_session)):
    inst = session.get(Instrument, body.instrument_id)
    if inst is None:
        raise HTTPException(404, "instrument not found")
    if body.currency not in ("GBp", "GBX"):
        body.currency = body.currency.upper()
    if _canon(body.currency) != _canon(inst.currency):
        raise HTTPException(
            422, f"trade currency {body.currency} does not match {inst.symbol}'s listing currency "
                 f"{inst.currency}")
    body.currency = inst.currency  # keep the instrument's spelling (GBp vs GBX)
    return add_trade(session, body)  # OversellError -> 422 via app handler


@router.delete("/trades/{trade_id}", status_code=204)
def remove_trade(trade_id: int, session: Session = Depends(get_session)):
    if not delete_trade(session, trade_id):  # OversellError -> 422 via app handler, trade kept
        raise HTTPException(404, "trade not found")
    return Response(status_code=204)


@router.get("/tax/{year}", response_model=TaxOut)
def get_tax(year: int, session: Session = Depends(get_session)):
    s = year_summary(session, year)
    return TaxOut(year=year, short_term_gains_eur=s.short_term_gains_eur,
                  long_term_gains_eur=s.long_term_gains_eur, estimated_tax_eur=s.estimated_tax_eur)
