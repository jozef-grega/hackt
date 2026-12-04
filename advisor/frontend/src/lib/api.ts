import type {
  Action, Backtest, Bucket, Dashboard, DepositPlan, EditableSettings, Holding, InstrumentCreateExtra,
  InstrumentDetail, InstrumentFilters, InstrumentPatch, InstrumentRow, NotifyChannel, PortfolioHistory, PricePoint,
  PriceRange, RiskProfile, SearchResult, SetupStatus, Settings, Signal, SignalFilters, SignalStatus, Tax, Trade, TradeDetail, TradeFilters, TradeIn, XtbCheckRow,
} from "./types"

const BASE = "/api"

/** An HTTP error from the backend; `message` is FastAPI's `detail` when it is readable. */
export class ApiError extends Error {
  readonly status: number
  readonly detail: unknown

  constructor(status: number, detail: unknown) {
    super(ApiError.describe(status, detail))
    this.name = "ApiError"
    this.status = status
    this.detail = detail
  }

  private static describe(status: number, detail: unknown): string {
    if (typeof detail === "string" && detail) return detail
    if (Array.isArray(detail)) {
      // FastAPI validation errors: [{loc, msg, ...}]
      const msgs = detail.map((d) => (d && typeof d === "object" && "msg" in d ? String(d.msg) : String(d)))
      if (msgs.length) return msgs.join("; ")
    }
    return `Request failed (${status})`
  }
}

type Query = Record<string, string | number | boolean | null | undefined>

function withQuery(path: string, query?: Query): string {
  if (!query) return path
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v))
  }
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}

async function request<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  const res = await fetch(BASE + withQuery(path, query), {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) {
    let detail: unknown = null
    try {
      detail = ((await res.json()) as { detail?: unknown }).detail
    } catch {
      // non-JSON error body
    }
    throw new ApiError(res.status, detail)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

// Dashboard & deposits
export const getDashboard = () => request<Dashboard>("GET", "/dashboard")
export const getActions = () => request<Action[]>("GET", "/actions")
export const getSetup = () => request<SetupStatus>("GET", "/setup")
export const getXtbCheck = () => request<XtbCheckRow[]>("GET", "/setup/xtb")
export const answerXtbCheck = (id: number, available: boolean) =>
  request<XtbCheckRow>("POST", `/setup/xtb/${id}`, { available })
export const planDeposit = (amount: number) => request<DepositPlan>("POST", "/deposit-plan", { amount_eur: amount })
/** Starts a full data update in the background (202); 409 while one is already running. */
export const refreshData = () => request<{ status: string }>("POST", "/refresh")

// Instruments
export const listInstruments = (filters: InstrumentFilters = {}) =>
  request<InstrumentRow[]>("GET", "/instruments", undefined, { ...filters })
export const getInstrument = (id: number) => request<InstrumentDetail>("GET", `/instruments/${id}`)
export const getPrices = (id: number, range: PriceRange = "1Y") =>
  request<PricePoint[]>("GET", `/instruments/${id}/prices`, undefined, { range })
export const updateInstrument = (id: number, patch: InstrumentPatch) =>
  request<InstrumentDetail>("PATCH", `/instruments/${id}`, patch)
/** `yahooSymbol` is validated by the backend against the price source before it is stored. */
export const searchSymbols = (q: string) => request<SearchResult[]>("GET", "/search", undefined, { q })
export const addInstrument = (yahooSymbol: string, extra: InstrumentCreateExtra = {}) =>
  request<InstrumentDetail>("POST", "/instruments", { yahoo_symbol: yahooSymbol, ...extra })

// Signals
export const listSignals = (filters: SignalFilters = {}) =>
  request<Signal[]>("GET", "/signals", undefined, { ...filters })
export const updateSignal = (id: number, status: SignalStatus) =>
  request<Signal>("PATCH", `/signals/${id}`, { status })
export const getBacktests = () => request<Backtest[]>("GET", "/backtests")

// Portfolio & tax
export const getPortfolio = () => request<Holding[]>("GET", "/portfolio")
export const getPortfolioHistory = (instrumentId?: number) =>
  request<PortfolioHistory>("GET", "/portfolio/history", undefined, { instrument_id: instrumentId })
export const listTrades = (filters: TradeFilters = {}) =>
  request<TradeDetail[]>("GET", "/trades", undefined, { ...filters })
export const addTrade = (t: TradeIn) => request<Trade>("POST", "/trades", t)
export const deleteTrade = (id: number) => request<void>("DELETE", `/trades/${id}`)
export const getTax = (year: number) => request<Tax>("GET", `/tax/${year}`)

// Settings
export const getSettings = () => request<Settings>("GET", "/settings")
/** Send only the keys that changed; see `changedSettings`. */
export const saveSettings = (s: Partial<EditableSettings>) => request<Settings>("PUT", "/settings", s)
export const getBuckets = () => request<Bucket[]>("GET", "/buckets")
export const saveBuckets = (b: Bucket[]) => request<Bucket[]>("PUT", "/buckets", b)
export const setRiskProfile = (p: RiskProfile) => request<Settings>("POST", "/settings/risk-profile", { profile: p })
export const testNotify = (ch: NotifyChannel) => request<{ ok: boolean }>("POST", "/notify/test", { channel: ch })

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  return ka.length === kb.length
    && ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/** The editable keys whose value differs between `original` and `edited` (deep compare). */
export function changedSettings(original: Settings, edited: Partial<Settings>): Partial<EditableSettings> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(edited)) {
    if (key === "risk_profile") continue
    if (!sameValue(value, original[key as keyof Settings])) out[key] = value
  }
  return out as Partial<EditableSettings>
}
