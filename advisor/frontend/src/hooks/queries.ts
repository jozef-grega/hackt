import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import * as api from "@/lib/api"
import type {
  Bucket, EditableSettings, InstrumentCreateExtra, InstrumentFilters, InstrumentPatch, NotifyChannel,
  PriceRange, RiskProfile, SignalStatus, TradeFilters, TradeIn, XtbCheckRow,
} from "@/lib/types"

/** Query keys; the first segment is what mutations invalidate. */
export const keys = {
  dashboard: ["dashboard"] as const,
  instruments: (f: InstrumentFilters = {}) => ["instruments", f] as const,
  instrument: (id: number) => ["instrument", id] as const,
  prices: (id: number, range: PriceRange) => ["prices", id, range] as const,
  signals: (status?: SignalStatus) => ["signals", status ?? "all"] as const,
  instrumentSignals: (id: number) => ["signals", "instrument", id] as const,
  backtests: ["backtests"] as const,
  portfolio: ["portfolio"] as const,
  trades: (f: TradeFilters = {}) => ["trades", f] as const,
  tax: (year: number) => ["tax", year] as const,
  settings: ["settings"] as const,
  buckets: ["buckets"] as const,
  search: (q: string) => ["search", q] as const,
  actions: ["actions"] as const,
  setup: ["setup"] as const,
  xtbCheck: ["setup", "xtb"] as const,
}

function useInvalidate() {
  const qc = useQueryClient()
  return (...roots: string[]) =>
    Promise.all(roots.map((root) => qc.invalidateQueries({ queryKey: [root] })))
}

// Queries
export const useDashboard = () => useQuery({ queryKey: keys.dashboard, queryFn: api.getDashboard })
export const useActions = () => useQuery({ queryKey: keys.actions, queryFn: api.getActions })
export const useSetup = () => useQuery({ queryKey: keys.setup, queryFn: api.getSetup })
export const useXtbCheck = () => useQuery({ queryKey: keys.xtbCheck, queryFn: api.getXtbCheck })

/** Your answer for one instrument: on XTB or not. Everything that suggests instruments follows it. */
export function useAnswerXtbCheck() {
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, available }: { id: number; available: boolean }) => api.answerXtbCheck(id, available),
    onSuccess: (row) => {
      qc.setQueryData<XtbCheckRow[]>(keys.xtbCheck, (rows) => rows?.map((r) => (r.id === row.id ? row : r)))
      return invalidate("setup", "instruments", "instrument", "actions", "dashboard", "signals")
    },
  })
}

export const useInstruments = (filters: InstrumentFilters = {}) =>
  useQuery({ queryKey: keys.instruments(filters), queryFn: () => api.listInstruments(filters),
             placeholderData: keepPreviousData })

export const useInstrument = (id: number) =>
  useQuery({ queryKey: keys.instrument(id), queryFn: () => api.getInstrument(id), enabled: Number.isFinite(id) })

export const usePrices = (id: number, range: PriceRange) =>
  useQuery({ queryKey: keys.prices(id, range), queryFn: () => api.getPrices(id, range),
             enabled: Number.isFinite(id), placeholderData: keepPreviousData })

export const useSignals = (status?: SignalStatus) =>
  useQuery({ queryKey: keys.signals(status), queryFn: () => api.listSignals({ status }) })

/** Every signal of one instrument, whether or not it is available at XTB. */
export const useInstrumentSignals = (id: number) =>
  useQuery({ queryKey: keys.instrumentSignals(id), queryFn: () => api.listSignals({ instrument_id: id }),
             enabled: Number.isFinite(id) })

export const useBacktests = () =>
  useQuery({ queryKey: keys.backtests, queryFn: api.getBacktests, staleTime: 10 * 60_000 })

export const usePortfolio = () => useQuery({ queryKey: keys.portfolio, queryFn: api.getPortfolio })

/** Whole portfolio, or one instrument's position; under "portfolio" so recording a trade refreshes it. */
export const usePortfolioHistory = (instrumentId?: number) =>
  useQuery({ queryKey: ["portfolio", "history", instrumentId ?? "all"],
             queryFn: () => api.getPortfolioHistory(instrumentId) })

export const useTrades = (filters: TradeFilters = {}) =>
  useQuery({ queryKey: keys.trades(filters), queryFn: () => api.listTrades(filters) })

export const useTax = (year: number) => useQuery({ queryKey: keys.tax(year), queryFn: () => api.getTax(year) })

export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: api.getSettings })

export const useBuckets = () => useQuery({ queryKey: keys.buckets, queryFn: api.getBuckets })

// Mutations
export const usePlanDeposit = () => useMutation({ mutationFn: (amount: number) => api.planDeposit(amount) })

export function useRefreshData() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: api.refreshData, onSuccess: () => invalidate("dashboard", "actions") })
}

export function useUpdateSignal() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: SignalStatus }) => api.updateSignal(id, status),
    onSuccess: () => invalidate("signals", "dashboard", "actions"),
  })
}

export function useUpdateInstrument() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: InstrumentPatch }) => api.updateInstrument(id, patch),
    onSuccess: () => invalidate("instrument", "instruments", "signals", "dashboard", "actions", "setup"),
  })
}

/** Yahoo Finance search; idle until there are at least 2 characters. */
export const useSymbolSearch = (q: string) =>
  useQuery({ queryKey: keys.search(q), queryFn: () => api.searchSymbols(q), enabled: q.length >= 2,
             staleTime: 5 * 60_000, retry: false })

export function useAddInstrument() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ yahooSymbol, extra }: { yahooSymbol: string; extra?: InstrumentCreateExtra }) =>
      api.addInstrument(yahooSymbol, extra),
    onSuccess: () => invalidate("instruments"),
  })
}

const PORTFOLIO_ROOTS = ["portfolio", "trades", "tax", "dashboard", "signals", "actions", "setup"]

export function useAddTrade() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (t: TradeIn) => api.addTrade(t),
    onSuccess: () => invalidate(...PORTFOLIO_ROOTS),
  })
}

export function useDeleteTrade() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: number) => api.deleteTrade(id),
    onSuccess: () => invalidate(...PORTFOLIO_ROOTS),
  })
}

export function useSaveSettings() {
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  return useMutation({
    /** Pass only the changed keys (see `changedSettings`). */
    mutationFn: (changes: Partial<EditableSettings>) => api.saveSettings(changes),
    onSuccess: (settings) => {
      qc.setQueryData(keys.settings, settings)
      return invalidate("dashboard", "setup", "actions")
    },
  })
}

export function useSaveBuckets() {
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (b: Bucket[]) => api.saveBuckets(b),
    onSuccess: (buckets) => {
      qc.setQueryData(keys.buckets, buckets)
      return invalidate("dashboard", "setup", "actions")
    },
  })
}

export function useSetRiskProfile() {
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (p: RiskProfile) => api.setRiskProfile(p),
    onSuccess: (settings) => {
      qc.setQueryData(keys.settings, settings)
      return invalidate("buckets", "dashboard")
    },
  })
}

export const useTestNotify = () => useMutation({ mutationFn: (ch: NotifyChannel) => api.testNotify(ch) })
