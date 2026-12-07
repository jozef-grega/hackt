import math
from collections.abc import Callable
from datetime import date
from typing import Literal

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.advice.case import investment_case
from app.analytics.cheapness import cheapness_score
from app.analytics.indicators import rsi, sma
from app.api.deps import get_price_source, get_session, get_symbol_info, get_symbol_search
from app.api.schemas import (InstrumentCreate, InstrumentDetail, InstrumentPatch, InstrumentRow,
                             PricePoint, SearchResult)
from app.data.fundamentals import pe_history
from app.data.prices import is_stale, refresh_prices
from app.data.sources import PriceSource, SourceError
from app.models import FundamentalSnapshot, Instrument, PriceDaily, SignalEvent

router = APIRouter()

RANGE_ROWS = {"1M": 21, "6M": 126, "1Y": 252, "5Y": 1260, "MAX": None}


def _num(x) -> float | None:
    return None if x is None or (isinstance(x, float) and math.isnan(x)) or pd.isna(x) else float(x)


def _price_frame(session: Session, instrument_id: int) -> pd.DataFrame:
    rows = session.execute(
        select(PriceDaily.date, PriceDaily.open, PriceDaily.high, PriceDaily.low, PriceDaily.close,
               PriceDaily.adj_close, PriceDaily.volume)
        .where(PriceDaily.instrument_id == instrument_id).order_by(PriceDaily.date)
    ).all()
    return pd.DataFrame(rows, columns=["date", "open", "high", "low", "close", "adj_close", "volume"])


def _adj_series(df: pd.DataFrame) -> pd.Series:
    return pd.Series(df["adj_close"].fillna(df["close"]).astype(float).values,
                     index=pd.to_datetime(df["date"]))


def _latest_snapshot(session: Session, instrument_id: int) -> FundamentalSnapshot | None:
    return session.scalars(
        select(FundamentalSnapshot).where(FundamentalSnapshot.instrument_id == instrument_id)
        .order_by(FundamentalSnapshot.as_of.desc()).limit(1)
    ).first()


def _cheapness(session: Session, instrument_id: int, series: pd.Series, history: pd.Series | None = None):
    snap = _latest_snapshot(session, instrument_id)
    pe_now = (snap.metrics or {}).get("pe_ttm") if snap else None
    if history is None:
        history = pe_history(session, instrument_id)
    return cheapness_score(series, history, pe_now)


def _pe_span(history: pd.Series | None) -> dict | None:
    if history is None or history.empty:
        return None
    return {"from": history.index[0].date().isoformat(), "to": history.index[-1].date().isoformat(),
            "points": int(len(history))}


@router.get("/instruments", response_model=list[InstrumentRow])
def list_instruments(
    type: str | None = None, theme: str | None = None, ucits: bool | None = None,
    accumulating: bool | None = None, currency: str | None = None, min_score: float | None = None,
    q: str | None = None, session: Session = Depends(get_session),
):
    query = select(Instrument).order_by(Instrument.id)
    if type:
        query = query.where(Instrument.type == type)
    if theme:
        query = query.where(Instrument.theme == theme)
    if ucits is not None:
        query = query.where(Instrument.ucits.is_(ucits))
    if accumulating is not None:
        query = query.where(Instrument.accumulating.is_(accumulating))
    if currency:
        query = query.where(Instrument.currency == currency)
    if q:
        like = f"%{q.lower()}%"
        query = query.where(func.lower(Instrument.symbol).like(like) | func.lower(Instrument.name).like(like))
    top = dict(session.execute(
        select(SignalEvent.instrument_id, func.max(SignalEvent.score))
        .where(SignalEvent.instrument_id.is_not(None), SignalEvent.status.in_(("new", "seen")))
        .group_by(SignalEvent.instrument_id)
    ).all())
    out: list[InstrumentRow] = []
    for inst in session.scalars(query):
        top_score = top.get(inst.id)
        if min_score is not None and (top_score is None or top_score < min_score):
            continue
        df = _price_frame(session, inst.id)
        latest = ret = cheap = last = None
        if not df.empty:
            last = df["date"].iloc[-1]
            latest = _num(df["close"].iloc[-1])
            s = _adj_series(df)
            if len(s) > 252:
                ret = float(s.iloc[-1] / s.iloc[-253] - 1)
            cheap = _cheapness(session, inst.id, s).score
        out.append(InstrumentRow(
            id=inst.id, symbol=inst.symbol, name=inst.name, type=inst.type, theme=inst.theme,
            currency=inst.currency, ucits=inst.ucits, accumulating=inst.accumulating,
            xtb_available=inst.xtb_available, on_watchlist=inst.on_watchlist,
            latest_price=latest, return_1y=ret, cheapness=cheap, top_signal_score=top_score,
            last_price_date=last, stale=is_stale(last, date.today()),
        ))
    return out


def _detail(session: Session, inst: Instrument) -> InstrumentDetail:
    df = _price_frame(session, inst.id)
    snap = _latest_snapshot(session, inst.id)
    last = None if df.empty else df["date"].iloc[-1]
    history = pe_history(session, inst.id)
    if df.empty:
        cheap = {"score": None, "components": {}, "price_only": True}
    else:
        r = _cheapness(session, inst.id, _adj_series(df), history)
        cheap = {"score": r.score, "components": r.components, "price_only": r.price_only}
    cheap["pe_history"] = _pe_span(history)
    fundamentals = (snap.metrics or {}) if snap else {}
    prices = pd.Series(dtype=float) if df.empty else _adj_series(df)
    case = investment_case(session, inst, prices, fundamentals, cheap["score"])
    return InstrumentDetail(
        id=inst.id, symbol=inst.symbol, yahoo_symbol=inst.yahoo_symbol, name=inst.name,
        exchange=inst.exchange, currency=inst.currency, type=inst.type, domicile=inst.domicile,
        ucits=inst.ucits, xtb_available=inst.xtb_available, accumulating=inst.accumulating,
        ter=inst.ter, theme=inst.theme, tags=inst.tags or [], on_watchlist=inst.on_watchlist,
        fundamentals=fundamentals, fundamentals_as_of=snap.as_of if snap else None,
        cheapness=cheap, case=case, last_price_date=last, stale=is_stale(last, date.today()),
    )


def _get_or_404(session: Session, instrument_id: int) -> Instrument:
    inst = session.get(Instrument, instrument_id)
    if inst is None:
        raise HTTPException(404, "instrument not found")
    return inst


@router.get("/instruments/{instrument_id}", response_model=InstrumentDetail)
def get_instrument(instrument_id: int, session: Session = Depends(get_session)):
    return _detail(session, _get_or_404(session, instrument_id))


@router.get("/instruments/{instrument_id}/prices", response_model=list[PricePoint])
def get_prices(instrument_id: int, range: Literal["1M", "6M", "1Y", "5Y", "MAX"] = "1Y",
               session: Session = Depends(get_session)):
    _get_or_404(session, instrument_id)
    df = _price_frame(session, instrument_id)
    if df.empty:
        return []
    close = df["close"].astype(float)
    ind = pd.DataFrame({
        "sma50": sma(close, 50), "sma200": sma(close, 200), "rsi14": rsi(close, 14),
        "drawdown": (close.rolling(252, min_periods=1).max() - close)
        / close.rolling(252, min_periods=1).max() * 100,
    }) if len(close) else pd.DataFrame()
    for col in ("sma50", "sma200", "rsi14"):
        if col not in ind:
            ind[col] = float("nan")
    df = pd.concat([df.drop(columns=["adj_close"]), ind], axis=1)
    rows = RANGE_ROWS[range]
    if rows is not None:
        df = df.iloc[-rows:]
    return [
        PricePoint(date=r["date"], open=_num(r["open"]), high=_num(r["high"]), low=_num(r["low"]),
                   close=_num(r["close"]), volume=_num(r["volume"]), sma50=_num(r["sma50"]),
                   sma200=_num(r["sma200"]), rsi14=_num(r["rsi14"]), drawdown=_num(r["drawdown"]))
        for r in df.to_dict("records")
    ]


@router.patch("/instruments/{instrument_id}", response_model=InstrumentDetail)
def patch_instrument(instrument_id: int, body: InstrumentPatch, session: Session = Depends(get_session)):
    inst = _get_or_404(session, instrument_id)
    changes = {}
    for field in body.model_fields_set:
        value = getattr(body, field)
        if field in ("xtb_available", "ucits", "on_watchlist", "tags") and value is None:
            continue  # non-nullable columns: null means "leave unchanged"
        changes[field] = value
    ucits = changes.get("ucits", inst.ucits)
    xtb = changes.get("xtb_available", inst.xtb_available)
    if inst.type == "etf" and not ucits and xtb:
        raise HTTPException(422, "a non-UCITS ETF cannot be marked available at XTB; "
                                 "verify and set ucits first, or leave it unavailable")
    for field, value in changes.items():
        setattr(inst, field, value)
    session.commit()
    return _detail(session, inst)


# Yahoo symbol suffixes of European exchanges, where EU retail investors buy UCITS funds.
EUROPEAN_SUFFIXES = {
    "DE", "F", "SG", "MU", "BE", "DU", "HM", "HA", "L", "IL", "AS", "PA", "BR", "LS", "MI", "MC", "SW", "VI",
    "ST", "CO", "HE", "OL", "IR", "WA", "PR", "AT", "BD", "LU",
}
_SEARCH_TYPES = {"EQUITY": "stock", "ETF": "etf"}


def _listing(symbol: str) -> Literal["europe", "us", "other"]:
    if "." not in symbol:
        return "us"
    return "europe" if symbol.rsplit(".", 1)[1].upper() in EUROPEAN_SUFFIXES else "other"


@router.get("/search", response_model=list[SearchResult])
def search_symbols(
    q: str, session: Session = Depends(get_session),
    search: Callable[[str], list[dict]] = Depends(get_symbol_search),
):
    """Companies and ETFs on Yahoo Finance matching a name or ticker, for adding to the app."""
    query = q.strip()
    if not 2 <= len(query) <= 60:
        raise HTTPException(422, "search for 2 to 60 characters")
    try:
        quotes = search(query)
    except Exception as exc:  # network, rate limit or a changed Yahoo response
        raise HTTPException(502, f"Yahoo search is unavailable right now: {exc}") from exc
    results: list[SearchResult] = []
    for qt in quotes:
        kind = _SEARCH_TYPES.get(str(qt.get("quoteType", "")).upper())
        symbol = str(qt.get("symbol") or "").strip()
        if kind is None or not symbol:
            continue
        results.append(SearchResult(
            symbol=symbol,
            name=qt.get("longname") or qt.get("shortname") or symbol,
            exchange=qt.get("exchDisp") or qt.get("exchange") or "",
            type=kind, listing=_listing(symbol),
        ))
    if results:
        known = dict(session.execute(
            select(Instrument.yahoo_symbol, Instrument.id)
            .where(Instrument.yahoo_symbol.in_([r.symbol for r in results]))).all())
        for r in results:
            r.instrument_id = known.get(r.symbol)
    # A US-listed fund can't be bought by EU retail investors: list those last, keeping Yahoo's order otherwise.
    results.sort(key=lambda r: r.type == "etf" and r.listing == "us")
    return results


@router.post("/instruments", response_model=InstrumentDetail, status_code=201)
def add_instrument(
    body: InstrumentCreate, session: Session = Depends(get_session),
    source: PriceSource = Depends(get_price_source),
    symbol_info: Callable[[str], dict] = Depends(get_symbol_info),
):
    symbol = body.symbol or body.yahoo_symbol
    if session.scalar(select(Instrument).where(Instrument.symbol == symbol)):
        raise HTTPException(409, f"instrument {symbol} already exists")
    try:
        probe = source.fetch_daily(body.yahoo_symbol, None)
    except SourceError as exc:
        raise HTTPException(422, f"could not validate {body.yahoo_symbol}: {exc}") from exc
    if probe.empty:
        raise HTTPException(422, f"no price data found for {body.yahoo_symbol}")
    info = symbol_info(body.yahoo_symbol) or {}
    currency = body.currency or info.get("currency")
    if not currency:
        raise HTTPException(422, "currency could not be determined; please provide it")
    kind = body.type or ("etf" if str(info.get("quoteType", "")).upper() in ("ETF", "MUTUALFUND") else "stock")
    name = body.name or info.get("longName") or info.get("shortName") or symbol
    # UCITS funds say so in their name; the owner can still correct it on the instrument page.
    ucits = body.ucits if body.ucits is not None else "UCITS" in name.upper()
    inst = Instrument(
        symbol=symbol, yahoo_symbol=body.yahoo_symbol,
        name=name,
        exchange=body.exchange or info.get("exchange") or "",
        currency=currency, quote_unit="minor" if currency in ("GBp", "GBX") else "major",
        type=kind, ucits=bool(ucits) if kind == "etf" else False,
        xtb_available=False, tags=["verify-on-xtb"],
    )
    session.add(inst)
    session.commit()
    refresh_prices(session, inst, [source])
    return _detail(session, inst)
