// Mirrors backend/app/api/schemas.py. Dates are ISO strings: `date` -> "YYYY-MM-DD", `datetime` -> ISO 8601.

export type ISODate = string
export type ISODateTime = string

export interface InstrumentRef {
  id: number
  symbol: string
  name: string
}

export type SignalStatus = "new" | "seen" | "dismissed" | "acted"

export interface SignalFilters {
  status?: SignalStatus
  /** One instrument's history, including instruments not marked available at XTB. */
  instrument_id?: number
}

export interface Signal {
  id: number
  detector: string
  label: string
  instrument: InstrumentRef | null
  date: ISODate
  score: number
  status: SignalStatus
  payload: Record<string, unknown>
  /** The order this idea suggests on XTB; null when it isn't a trade, or once it's acted on or dismissed. */
  order?: SuggestedOrder | null
}

export interface SuggestedOrder {
  side: "buy" | "sell"
  symbol: string
  /** null when there's no room for a short-term buy; `note` says why. */
  amount_eur: number | null
  units: number | null
  price: number
  currency: string
  stop: number | null
  stop_pct: number | null
  target: number | null
  target_pct: number | null
  /** One line to copy, as you'd enter it on XTB. */
  text: string
  note: string | null
}

/** One line of "What to do now", most important first. */
export interface Action {
  rank: number
  tone: "urgent" | "warn" | "action" | "info" | "ok"
  kind: "sell" | "stale" | "cap" | "ideas" | "deposit" | "tax_free" | "ok"
  title: string
  detail: string | null
  link: string
  signal_id: number | null
}

export type SetupStepKey = "xtb" | "profile" | "notifications" | "holdings"

export interface SetupStatus {
  steps: { key: SetupStepKey; done: boolean; remaining?: number }[]
  complete: boolean
  dismissed: boolean
  risk_profile: RiskProfile | null
}

export interface XtbCheckRow {
  id: number
  symbol: string
  name: string
  type: InstrumentType
  exchange: string
  currency: string
  xtb_available: boolean
  /** You've answered for it; false while it's still the starter list's guess. */
  checked: boolean
}

export interface AllocationRow {
  bucket_key: string
  name: string
  target_pct: number
  actual_pct: number
}

export interface PortfolioSummary {
  value_eur: number
  cost_eur: number
  unrealised_eur: number
  allocation: AllocationRow[]
  opportunity_pct: number
  opportunity_cap_pct: number
  cap_exceeded: boolean
  /** Holdings left out of the totals, e.g. "AAPL: missing FX rate for USD on 2026-12-01; left out of the totals". */
  notes?: string[]
}

export interface SourceStatus {
  source: string
  last_success: ISODateTime | null
  last_failure: ISODateTime | null
  last_error: string | null
}

export interface Dashboard {
  portfolio: PortfolioSummary
  top_ideas: Signal[]
  sources: SourceStatus[]
  data_as_of: ISODate | null
}

export interface PlanLine {
  bucket_key: string
  instrument_id: number
  symbol: string
  amount_eur: number
  reason: string
}

export interface DepositPlan {
  lines: PlanLine[]
  as_of: ISODate
  notes: string[]
}

export type InstrumentType = "stock" | "etf"

export interface InstrumentRow {
  id: number
  symbol: string
  name: string
  type: string
  theme: string | null
  currency: string
  ucits: boolean
  accumulating: boolean | null
  xtb_available: boolean
  on_watchlist: boolean
  latest_price: number | null
  /** Fraction, e.g. 0.12 = 12 %. */
  return_1y: number | null
  cheapness: number | null
  top_signal_score: number | null
  last_price_date: ISODate | null
  /** No price, or the last price is older than 7 days. */
  stale: boolean
}

export interface InstrumentFilters {
  type?: string
  theme?: string
  ucits?: boolean
  accumulating?: boolean
  currency?: string
  min_score?: number
  q?: string
}

export interface PeHistorySpan {
  from: ISODate
  to: ISODate
  points: number
}

export interface Cheapness {
  score: number | null
  components: Record<string, number | null>
  price_only: boolean
  /** Stored P/E snapshots behind the "pe" component; null when there are none. */
  pe_history?: PeHistorySpan | null
}

export interface InstrumentDetail {
  id: number
  symbol: string
  yahoo_symbol: string
  name: string
  exchange: string
  currency: string
  type: string
  domicile: string | null
  ucits: boolean
  xtb_available: boolean
  accumulating: boolean | null
  ter: number | null
  theme: string | null
  tags: string[]
  on_watchlist: boolean
  fundamentals: Record<string, unknown>
  fundamentals_as_of: ISODate | null
  cheapness: Cheapness
  /** The case for and against it, in plain words. */
  case: InvestmentCase
  last_price_date: ISODate | null
  /** No price, or the last price is older than 7 days. */
  stale: boolean
}

export interface InvestmentCase {
  headline: string
  what: string
  for: string[]
  against: string[]
  /** The strong open idea the headline refers to, if any. */
  idea_id: number | null
}

export interface InstrumentPatch {
  xtb_available?: boolean
  ucits?: boolean
  on_watchlist?: boolean
  theme?: string | null
  tags?: string[]
}

/** A Yahoo Finance match from GET /search. */
export interface SearchResult {
  symbol: string
  name: string
  exchange: string
  type: InstrumentType
  listing: "europe" | "us" | "other"
  /** Already in the app: open it instead of adding it again. */
  instrument_id: number | null
}

export interface InstrumentCreateExtra {
  symbol?: string
  name?: string
  type?: InstrumentType
  currency?: string
  exchange?: string
  ucits?: boolean
}

export type PriceRange = "1M" | "6M" | "1Y" | "5Y" | "MAX"

export interface PricePoint {
  date: ISODate
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  volume: number | null
  sma50: number | null
  sma200: number | null
  rsi14: number | null
  /** Percent below the trailing 252-day high. */
  drawdown: number | null
}

export interface Backtest {
  detector: string
  label: string
  /** null until the worker has computed this backtest (see `computed_at`). */
  signals: number | null
  /** Keyed by horizon in trading days: "21", "63", "126", "252". */
  hit_rate: Record<string, number | null>
  avg_return: Record<string, number | null>
  first_date: ISODate | null
  last_date: ISODate | null
  computed_at: ISODateTime | null
}

export type BucketTag = "core" | "opportunity"

export interface Lot {
  trade_id: number | null
  buy_date: ISODate
  qty_open: number
  /** null when the FX rate for the buy is missing (see Holding.notes). */
  cost_per_unit_eur: number | null
  bucket_tag: string
  tax_free_date: ISODate
}

export interface Holding {
  instrument: InstrumentRef
  qty: number
  /** null when an FX rate for a buy is missing (see notes). */
  cost_eur: number | null
  value_eur: number | null
  unrealised_eur: number | null
  bucket_tag: string
  next_tax_free_date: ISODate | null
  days_to_tax_free: number | null
  lots: Lot[]
  /** e.g. "missing FX rate for USD on 2026-12-01". */
  notes?: string[]
}

export interface TradeIn {
  date: ISODate
  instrument_id: number
  side: "buy" | "sell"
  qty: number
  price: number
  fees?: number
  /** XTB's currency conversion fee, in EUR; only for instruments not quoted in EUR. */
  fx_fee_eur?: number
  currency: string
  bucket_tag?: BucketTag
  signal_event_id?: number | null
  target_price?: number | null
  stop_price?: number | null
  note?: string | null
}

export interface Trade {
  id: number
  date: ISODate
  instrument_id: number
  side: string
  qty: number
  price: number
  fees: number
  currency: string
  bucket_tag: string
}

export interface TradeDetail {
  id: number
  date: ISODate
  instrument: InstrumentRef
  side: string
  qty: number
  price: number
  fees: number
  fx_fee_eur: number
  currency: string
  bucket_tag: string
  signal_event_id: number | null
  target_price: number | null
  stop_price: number | null
  note: string | null
}

/** GET /portfolio/history: daily value against the money still in it, from the first trade. */
export interface HistoryPoint {
  date: string
  /** null when a held instrument had no price yet that day, or an exchange rate was missing. */
  value_eur: number | null
  invested_eur: number | null
}

export interface PortfolioHistory {
  points: HistoryPoint[]
  /** Gains locked in by sells, all years; null when an exchange rate is missing. */
  realised_eur: number | null
}

export interface TradeFilters {
  instrument_id?: number
  year?: number
}

export interface Tax {
  year: number
  short_term_gains_eur: number
  long_term_gains_eur: number
  estimated_tax_eur: number
}

export interface Bucket {
  key: string
  name: string
  target_pct: number
  preferred_instrument_id: number | null
  alternative_ids: number[]
}

export type RiskProfile = "cautious" | "balanced" | "growth"

export type Allocation = Record<"world" | "nasdaq100" | "tech", number>

/** GET/PUT /api/settings (effective values: stored overrides on top of defaults). */
export interface Settings {
  tz: string
  min_order_eur: number
  alert_position_eur: number
  deposit_cheapness_margin: number
  opportunity_cap_cautious: number
  opportunity_cap_balanced: number
  opportunity_cap_growth: number
  opportunity_cap_pct: number
  allocation_cautious: Allocation
  allocation_balanced: Allocation
  allocation_growth: Allocation
  quality_dip_drawdown_pct: number
  rsi_period: number
  rsi_oversold: number
  valuation_low_percentile: number
  breakout_volume_multiple: number
  breakout_volume_avg_days: number
  drift_threshold_pp: number
  tax_free_approaching_days: number
  alert_cooldown_days: number
  notify_min_score: number
  notify_max_per_day: number
  notify_quiet_start: string
  notify_quiet_end: string
  notify_weekly_digest: boolean
  notify_phone: boolean
  notify_pc: boolean
  notify_monthly_deposit_reminder: boolean
  notify_enabled: boolean
  notify_detectors: Record<string, boolean>
  ntfy_server: string
  ntfy_topic: string | null
  app_base_url: string
  setup_profile_confirmed: boolean
  setup_notifications_done: boolean
  setup_holdings_done: boolean
  setup_dismissed: boolean
  tax_rate_low: number
  tax_threshold_eur: number
  tax_rate_high: number
  tax_short_term_exemption_eur: number
  tax_long_term_exemption_cap_eur: number
  tax_health_levy_enabled: boolean
  tax_health_levy_rate: number
  tax_other_income_eur: number
  daily_update_time: string
  daily_update_days: string
  intraday_interval_minutes: number
  intraday_start: string
  intraday_end: string
  intraday_days: string
  /** Read-only: set via POST /api/settings/risk-profile. */
  risk_profile: RiskProfile | null
}

/** The refresh schedule is fixed in the worker; PUT /api/settings rejects these keys. */
export type ScheduleSettingKey =
  | "tz" | "daily_update_time" | "daily_update_days" | "intraday_interval_minutes"
  | "intraday_start" | "intraday_end" | "intraday_days"

/** Keys accepted by PUT /api/settings (risk_profile and the schedule are not among them). */
export type EditableSettings = Omit<Settings, "risk_profile" | ScheduleSettingKey>

export type NotifyChannel = "pc" | "phone"
