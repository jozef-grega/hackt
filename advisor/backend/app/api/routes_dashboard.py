from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.api.deps import get_session, get_session_factory
from app.api.routes_settings import effective_settings
from app.api.routes_signals import only_suggestable, signal_out
from app.api.schemas import AllocationRow, DashboardOut, PortfolioSummary, SourceOut
from app.jobs import manual
from app.models import PriceDaily, SignalEvent, SourceStatus
from app.portfolio.lots import holdings
from app.portfolio.splitter import core_value_by_bucket

router = APIRouter()

TOP_IDEAS = 5


def _portfolio_summary(session: Session) -> PortfolioSummary:
    today = date.today()
    held = holdings(session, today)
    valued = [h for h in held if h.value_eur is not None and h.cost_eur is not None]
    value = sum(h.value_eur for h in valued)
    cost = sum(h.cost_eur for h in valued)
    notes = [f"{h.instrument.symbol}: {n}; left out of the totals" for h in held for n in h.notes]
    opp_value = 0.0
    for h in held:
        if h.value_eur is None or h.qty <= 0:
            continue
        opp_qty = sum(lot.qty_open for lot in h.lots if lot.bucket_tag == "opportunity")
        opp_value += h.value_eur * opp_qty / h.qty
    buckets, _, core_value, _ = core_value_by_bucket(session, today)
    core_total = sum(core_value.values())
    allocation = [
        AllocationRow(bucket_key=b.key, name=b.name, target_pct=b.target_pct,
                      actual_pct=core_value[b.id] / core_total * 100 if core_total else 0.0)
        for b in buckets
    ]
    cap = float(effective_settings(session)["opportunity_cap_pct"])
    opp_pct = opp_value / value * 100 if value else 0.0
    return PortfolioSummary(
        value_eur=value, cost_eur=cost, unrealised_eur=value - cost, allocation=allocation,
        opportunity_pct=opp_pct, opportunity_cap_pct=cap, cap_exceeded=opp_pct > cap, notes=notes,
    )


@router.get("/dashboard", response_model=DashboardOut)
def dashboard(session: Session = Depends(get_session)):
    ideas = session.scalars(
        only_suggestable(select(SignalEvent)).where(SignalEvent.status == "new")
        .order_by(SignalEvent.score.desc(), SignalEvent.date.desc()).limit(TOP_IDEAS))
    return DashboardOut(
        portfolio=_portfolio_summary(session),
        top_ideas=[signal_out(session, e) for e in ideas],  # no order: the Dashboard links to Ideas
        sources=[SourceOut(source=s.source, last_success=s.last_success, last_failure=s.last_failure,
                           last_error=s.last_error)
                 for s in session.scalars(select(SourceStatus).order_by(SourceStatus.source))],
        data_as_of=session.scalar(select(func.max(PriceDaily.date))),
    )


@router.post("/refresh", status_code=202)
def refresh(session_factory: sessionmaker = Depends(get_session_factory)) -> dict:
    """Run a full data update (as the 22:30 job) in a background thread of the API process."""
    if not manual.start_refresh(session_factory):
        raise HTTPException(409, "a data refresh is already running")
    return {"status": "started"}
