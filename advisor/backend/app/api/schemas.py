from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class InstrumentRef(BaseModel):
    id: int
    symbol: str
    name: str


class SignalOut(BaseModel):
    id: int
    detector: str
    label: str
    instrument: InstrumentRef | None
    date: date
    score: float
    status: str
    payload: dict
    # The order this idea suggests (amount, units, stop, target, copyable text); None if it isn't a trade.
    order: dict | None = None


class SignalPatch(BaseModel):
    status: Literal["new", "seen", "dismissed", "acted"]


class AllocationRow(BaseModel):
    bucket_key: str
    name: str
    target_pct: float
    actual_pct: float


class PortfolioSummary(BaseModel):
    value_eur: float
    cost_eur: float
    unrealised_eur: float
    allocation: list[AllocationRow]
    opportunity_pct: float
    opportunity_cap_pct: float
    cap_exceeded: bool
    notes: list[str] = []  # e.g. holdings left out because an FX rate is missing


class SourceOut(BaseModel):
    source: str
    last_success: datetime | None
    last_failure: datetime | None
    last_error: str | None


class DashboardOut(BaseModel):
    portfolio: PortfolioSummary
    top_ideas: list[SignalOut]
    sources: list[SourceOut]
    data_as_of: date | None


class DepositIn(BaseModel):
    amount_eur: float = Field(gt=0)


class PlanLineOut(BaseModel):
    bucket_key: str
    instrument_id: int
    symbol: str
    amount_eur: float
    reason: str


class DepositPlanOut(BaseModel):
    lines: list[PlanLineOut]
    as_of: date
    notes: list[str]


class InstrumentRow(BaseModel):
    id: int
    symbol: str
    name: str
    type: str
    theme: str | None
    currency: str
    ucits: bool
    accumulating: bool | None
    xtb_available: bool
    on_watchlist: bool
    latest_price: float | None
    return_1y: float | None
    cheapness: float | None
    top_signal_score: float | None
    last_price_date: date | None
    stale: bool  # no price, or last price older than 7 days


class InstrumentDetail(BaseModel):
    id: int
    symbol: str
    yahoo_symbol: str
    name: str
    exchange: str
    currency: str
    type: str
    domicile: str | None
    ucits: bool
    xtb_available: bool
    accumulating: bool | None
    ter: float | None
    theme: str | None
    tags: list
    on_watchlist: bool
    fundamentals: dict
    fundamentals_as_of: date | None
    cheapness: dict
    case: dict
    last_price_date: date | None
    stale: bool


class InstrumentPatch(BaseModel):
    xtb_available: bool | None = None
    ucits: bool | None = None
    on_watchlist: bool | None = None
    theme: str | None = None
    tags: list[str] | None = None


class InstrumentCreate(BaseModel):
    yahoo_symbol: str = Field(min_length=1)
    symbol: str | None = None
    name: str | None = None
    type: Literal["stock", "etf"] | None = None
    currency: str | None = None
    exchange: str | None = None
    ucits: bool | None = None


class SearchResult(BaseModel):
    symbol: str
    name: str
    exchange: str
    type: Literal["stock", "etf"]
    listing: Literal["europe", "us", "other"]
    # Set when this symbol is already in the app: open it instead of adding it again.
    instrument_id: int | None = None


class PricePoint(BaseModel):
    date: date
    open: float | None
    high: float | None
    low: float | None
    close: float | None
    volume: float | None
    sma50: float | None
    sma200: float | None
    rsi14: float | None
    drawdown: float | None


class BacktestOut(BaseModel):
    detector: str
    label: str
    signals: int | None  # None: not computed yet
    hit_rate: dict[str, float | None]
    avg_return: dict[str, float | None]
    first_date: date | None
    last_date: date | None
    computed_at: datetime | None


class LotOut(BaseModel):
    trade_id: int | None
    buy_date: date
    qty_open: float
    cost_per_unit_eur: float | None  # None: FX rate for the buy missing
    bucket_tag: str
    tax_free_date: date


class HoldingOut(BaseModel):
    instrument: InstrumentRef
    qty: float
    cost_eur: float | None
    value_eur: float | None
    unrealised_eur: float | None
    bucket_tag: str
    next_tax_free_date: date | None
    days_to_tax_free: int | None
    lots: list[LotOut]
    notes: list[str]  # e.g. "missing FX rate for USD on 2026-12-01"


class HistoryPointOut(BaseModel):
    date: date
    value_eur: float | None
    invested_eur: float | None


class PortfolioHistoryOut(BaseModel):
    points: list[HistoryPointOut]
    realised_eur: float | None


class TradeOut(BaseModel):
    id: int
    date: date
    instrument_id: int
    side: str
    qty: float
    price: float
    fees: float
    fx_fee_eur: float = 0.0
    currency: str
    bucket_tag: str


class TradeDetail(BaseModel):
    id: int
    date: date
    instrument: InstrumentRef
    side: str
    qty: float
    price: float
    fees: float
    fx_fee_eur: float = 0.0
    currency: str
    bucket_tag: str
    signal_event_id: int | None
    target_price: float | None
    stop_price: float | None
    note: str | None


class TaxOut(BaseModel):
    year: int
    short_term_gains_eur: float
    long_term_gains_eur: float
    estimated_tax_eur: float


class BucketOut(BaseModel):
    key: str
    name: str
    target_pct: float
    preferred_instrument_id: int | None
    alternative_ids: list[int]


class RiskProfileIn(BaseModel):
    profile: Literal["cautious", "balanced", "growth"]


class NotifyTestIn(BaseModel):
    channel: str
