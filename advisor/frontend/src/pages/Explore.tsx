import { type ReactNode, useEffect, useMemo, useState } from "react"
import { ArrowDown, ArrowUp, Check, CircleDashed, Search, Star } from "lucide-react"
import { Link, useSearchParams } from "react-router"
import { AddInstrumentDialog } from "@/components/AddInstrumentDialog"
import { PageHeader } from "@/components/PageHeader"
import { ScorePill } from "@/components/ScorePill"
import { Button } from "@/components/ui/button"
import { useInstruments } from "@/hooks/queries"
import { formatDate, formatNumber, formatPct } from "@/lib/format"
import { themeLabel, typeLabel } from "@/lib/labels"
import { toneOf } from "@/lib/tone"
import type { InstrumentFilters, InstrumentRow } from "@/lib/types"
import { cn } from "@/lib/utils"
import { TermHint } from "@/components/Term"
import type { TermKey } from "@/lib/glossary"

const CONTROL = "h-9 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"

// Filters live in the URL so the list survives a visit to an instrument and back.
function filtersFrom(params: URLSearchParams): InstrumentFilters {
  const bool = (k: string) => (params.get(k) === "true" ? true : params.get(k) === "false" ? false : undefined)
  const min = Number(params.get("min_score"))
  return {
    q: params.get("q") || undefined,
    type: params.get("type") || undefined,
    theme: params.get("theme") || undefined,
    currency: params.get("currency") || undefined,
    ucits: bool("ucits"),
    accumulating: bool("accumulating"),
    min_score: params.get("min_score") && Number.isFinite(min) ? min : undefined,
  }
}

type SortKey = "symbol" | "theme" | "return_1y" | "cheapness" | "top_signal_score"
type Dir = "asc" | "desc"

function compare(a: InstrumentRow, b: InstrumentRow, key: SortKey, dir: Dir): number {
  const x = a[key]
  const y = b[key]
  // Missing values sit at the bottom in either direction.
  if (x === null && y === null) return a.symbol.localeCompare(b.symbol)
  if (x === null) return 1
  if (y === null) return -1
  const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))
  return (dir === "asc" ? order : -order) || a.symbol.localeCompare(b.symbol)
}

function withParam(params: URLSearchParams, key: string, value: string): URLSearchParams {
  const next = new URLSearchParams(params)
  if (value) next.set(key, value)
  else next.delete(key)
  return next
}

/** Delayed copy of a value, so typing doesn't send a request per keystroke. */
function useDebounced<T>(value: T, ms = 250): T {
  const [out, setOut] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setOut(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return out
}

function Select({ label, term, value, onChange, children }: {
  label: string; term?: TermKey; value: string; onChange: (v: string) => void; children: ReactNode
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
      <span className="flex items-center gap-1">{label}{term && <TermHint k={term} />}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(CONTROL, "text-foreground")}>
        {children}
      </select>
    </label>
  )
}

function FilterBar({ all }: { all: InstrumentRow[] }) {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get("q") ?? "")
  const [min, setMin] = useState(params.get("min_score") ?? "")
  const debouncedQ = useDebounced(q)
  const debouncedMin = useDebounced(min)

  const set = (key: string, value: string) => setParams((p) => withParam(p, key, value), { replace: true })

  // Typed filters reach the URL once typing pauses; the guard stops a write when nothing changed.
  const urlQ = params.get("q") ?? ""
  const urlMin = params.get("min_score") ?? ""
  useEffect(() => {
    const value = debouncedQ.trim()
    if (value !== urlQ) setParams((p) => withParam(p, "q", value), { replace: true })
  }, [debouncedQ, urlQ, setParams])
  useEffect(() => {
    if (debouncedMin !== urlMin) setParams((p) => withParam(p, "min_score", debouncedMin), { replace: true })
  }, [debouncedMin, urlMin, setParams])

  const themes = useMemo(() => [...new Set(all.map((r) => r.theme).filter((t): t is string => !!t))].sort(), [all])
  const currencies = useMemo(() => [...new Set(all.map((r) => r.currency))].sort(), [all])
  const v = (k: string) => params.get(k) ?? ""

  return (
    <search className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-4 sm:grid-cols-3 lg:grid-cols-[minmax(12rem,1.6fr)_repeat(6,minmax(0,1fr))]">
      <label className="col-span-2 flex flex-col gap-1 text-xs text-muted-foreground sm:col-span-3 lg:col-span-1">
        Search
        <span className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name or symbol"
            className={cn(CONTROL, "w-full pl-8 text-foreground")}
          />
        </span>
      </label>
      <Select label="Type" term="etf" value={v("type")} onChange={(x) => set("type", x)}>
        <option value="">All</option>
        <option value="etf">ETFs</option>
        <option value="stock">Stocks</option>
      </Select>
      <Select label="Theme" value={v("theme")} onChange={(x) => set("theme", x)}>
        <option value="">All</option>
        {themes.map((t) => <option key={t} value={t}>{themeLabel(t)}</option>)}
      </Select>
      <Select label="UCITS" term="ucits" value={v("ucits")} onChange={(x) => set("ucits", x)}>
        <option value="">Any</option>
        <option value="true">UCITS only</option>
        <option value="false">Not UCITS</option>
      </Select>
      <Select label="Income" term="accumulating" value={v("accumulating")} onChange={(x) => set("accumulating", x)}>
        <option value="">Any</option>
        <option value="true">Accumulating</option>
        <option value="false">Distributing</option>
      </Select>
      <Select label="Currency" value={v("currency")} onChange={(x) => set("currency", x)}>
        <option value="">Any</option>
        {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
      </Select>
      <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">Min signal score<TermHint k="score" /></span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          step={5}
          value={min}
          onChange={(e) => setMin(e.target.value)}
          placeholder="0–100"
          className={cn(CONTROL, "w-full text-foreground tabular")}
        />
      </label>
    </search>
  )
}

/** One-year return as a figure with a small bar either side of zero (the list carries no price series). */
function ReturnCell({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground" title="Less than a year of prices">—</span>
  const tone = toneOf(value)
  const w = Math.min(1, Math.abs(value) / 0.3) * 20
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <svg aria-hidden width="42" height="8" viewBox="0 0 42 8" className="hidden shrink-0 sm:block">
        <rect x="0" y="3.5" width="42" height="1" className="fill-border" />
        <rect x="20.5" y="0" width="1" height="8" className="fill-muted-foreground/50" />
        <rect x={value >= 0 ? 21 : 21 - w} y="1.5" width={Math.max(w, 1)} height="5" rx="1"
              className={tone === "loss" ? "fill-loss" : "fill-gain"} />
      </svg>
      <span className={cn("tabular", tone === "loss" ? "text-loss" : tone === "gain" ? "text-gain" : "")}>
        {formatPct(value, { fraction: true, signed: true })}
      </span>
    </span>
  )
}

function SortHeader({ label, k, term, sort, onSort, className }: {
  label: string; k: SortKey; term?: TermKey; sort: { key: SortKey; dir: Dir }; onSort: (k: SortKey) => void; className?: string
}) {
  const active = sort.key === k
  const Icon = sort.dir === "asc" ? ArrowUp : ArrowDown
  return (
    <th scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
        className={cn("px-3 py-2 font-medium", className)}>
      <button type="button" onClick={() => onSort(k)}
              className={cn("inline-flex items-center gap-1 rounded hover:text-foreground", active && "text-foreground")}>
        {label}
        {active ? <Icon aria-hidden className="size-3" /> : <span aria-hidden className="size-3" />}
      </button>
      {term && <TermHint k={term} className="ml-0.5" />}
    </th>
  )
}

function InstrumentTable({ rows }: { rows: InstrumentRow[] }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: Dir }>({ key: "top_signal_score", dir: "desc" })
  const sorted = useMemo(() => [...rows].sort((a, b) => compare(a, b, sort.key, sort.dir)), [rows, sort])
  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" }
      : { key, dir: key === "symbol" || key === "theme" ? "asc" : "desc" }))

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <table className="w-full text-sm">
        <caption className="sr-only">Instruments, sortable by column</caption>
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <SortHeader label="Instrument" k="symbol" sort={sort} onSort={onSort} className="pl-4" />
            <SortHeader label="Theme" k="theme" sort={sort} onSort={onSort} className="hidden md:table-cell" />
            <th scope="col" className="hidden px-3 py-2 text-right font-medium lg:table-cell">Price</th>
            <SortHeader label="1 year" k="return_1y" term="return_1y" sort={sort} onSort={onSort} className="text-right" />
            <SortHeader label="Cheapness" k="cheapness" term="cheapness" sort={sort} onSort={onSort} className="hidden text-right md:table-cell" />
            <SortHeader label="Signal" k="top_signal_score" term="score" sort={sort} onSort={onSort} className="text-right" />
            <th scope="col" className="hidden px-3 py-2 pr-4 font-medium sm:table-cell">On XTB</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {sorted.map((r) => (
            <tr key={r.id} className="relative transition-colors hover:bg-accent/40">
              <td className="max-w-0 px-3 py-2.5 pl-4 sm:w-[34%]">
                <Link to={`/instrument/${r.id}`} className="block min-w-0 after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring">
                  <span className="flex items-center gap-1.5 font-medium">
                    {r.symbol}
                    {r.on_watchlist && <Star aria-label="On watchlist" className="size-3.5 fill-brass text-brass" />}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{r.name}</span>
                </Link>
              </td>
              <td className="hidden px-3 py-2.5 md:table-cell">
                <span className="block">{themeLabel(r.theme)}</span>
                <span className="block text-xs text-muted-foreground">
                  {typeLabel(r.type)}{r.type === "etf" && !r.ucits ? ", not UCITS" : ""}
                </span>
              </td>
              <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular lg:table-cell">
                {formatNumber(r.latest_price)} <span className="text-xs text-muted-foreground">{r.currency}</span>
                {r.stale && (
                  <span className="block text-xs text-warn"
                        title={r.last_price_date ? `Last price ${formatDate(r.last_price_date)}` : "No price data yet"}>
                    Stale price
                  </span>
                )}
              </td>
              <td className="px-3 py-2.5 text-right whitespace-nowrap"><ReturnCell value={r.return_1y} /></td>
              <td className="hidden px-3 py-2.5 text-right tabular md:table-cell">
                {r.cheapness === null ? <span className="text-muted-foreground">—</span> : Math.round(r.cheapness)}
              </td>
              <td className="px-3 py-2.5 text-right">
                {r.top_signal_score === null ? <span className="text-muted-foreground">—</span> : <ScorePill score={r.top_signal_score} />}
              </td>
              <td className="hidden px-3 py-2.5 pr-4 whitespace-nowrap sm:table-cell">
                {r.xtb_available ? (
                  <span className="inline-flex items-center gap-1.5"><Check aria-hidden className="size-3.5 text-gain" />Available</span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground"><CircleDashed aria-hidden className="size-3.5" />Not checked</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function Explore() {
  const [params, setParams] = useSearchParams()
  // Remounts the filter bar so its typed fields empty too.
  const [resetKey, setResetKey] = useState(0)
  const filters = filtersFrom(params)
  const filtered = Object.values(filters).some((x) => x !== undefined)
  const list = useInstruments(filters)
  const all = useInstruments()
  const rows = list.data ?? []

  return (
    <>
      <PageHeader
        title="Explore"
        description="Every instrument in your universe. Only those you've confirmed on XTB are ever suggested."
        actions={<AddInstrumentDialog />}
      />
      <FilterBar key={resetKey} all={all.data ?? []} />

      {list.isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
          <span className="text-warn">Couldn't load instruments: {list.error.message}.</span>
          <Button size="sm" variant="outline" onClick={() => void list.refetch()}>Retry</Button>
        </div>
      )}

      {list.isPending ? (
        <div aria-busy="true" className="h-96 animate-pulse rounded-lg border bg-card motion-reduce:animate-none">
          <span className="sr-only">Loading instruments…</span>
        </div>
      ) : rows.length > 0 ? (
        <>
          <p className="-mb-3 text-xs text-muted-foreground" aria-live="polite">
            {rows.length} {rows.length === 1 ? "instrument" : "instruments"}. Prices in their listing currency;
            cheapness is 0–100 against the instrument's own history.
          </p>
          <InstrumentTable rows={rows} />
        </>
      ) : list.isSuccess && (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-6 text-sm">
          {filtered ? (
            <>
              <p>No instruments match these filters.</p>
              <Button variant="outline" size="sm" onClick={() => { setParams({}, { replace: true }); setResetKey((k) => k + 1) }}>Clear filters</Button>
            </>
          ) : (
            <p>Your universe is empty. Add an instrument by its Yahoo symbol to start.</p>
          )}
        </div>
      )}
    </>
  )
}
