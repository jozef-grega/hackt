import { lazy, type ReactNode, Suspense, useMemo, useState } from "react"
import { ArrowLeft, Star } from "lucide-react"
import { Link, useParams } from "react-router"
import { BacktestTable } from "@/components/BacktestTable"
import { Disclaimer } from "@/components/Disclaimer"
import { FreshnessBadge } from "@/components/FreshnessBadge"
import { PageHeader } from "@/components/PageHeader"
import { PRICE_ONLY_HELP, PriceOnlyTag } from "@/components/PriceOnlyTag"
import { ScorePill } from "@/components/ScorePill"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import {
  useBacktests, useDashboard, useInstrument, useInstrumentSignals, usePrices, useTrades, useUpdateInstrument,
} from "@/hooks/queries"
import { formatDate, formatNumber, formatPct } from "@/lib/format"
import { distributionLabel, themeLabel, typeLabel } from "@/lib/labels"
import { toneOf } from "@/lib/tone"
import type { InstrumentDetail, PriceRange, Signal } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Term, TermHint } from "@/components/Term"
import { WhyConsider } from "@/components/WhyConsider"
import { YourPosition } from "@/components/YourPosition"
import type { TermKey } from "@/lib/glossary"

// Chart code (lightweight-charts) loads with the instrument page's charts, not with the app shell.
const PriceChart = lazy(() => import("@/components/PriceChart").then((m) => ({ default: m.PriceChart })))
const DrawdownChart = lazy(() => import("@/components/DrawdownChart").then((m) => ({ default: m.DrawdownChart })))

function Panel({ id, title, term, aside, children, className }: {
  id: string; title: string; term?: TermKey; aside?: ReactNode; children: ReactNode; className?: string
}) {
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4 sm:p-5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={id} className="text-lg font-semibold">{term ? <Term k={term}>{title}</Term> : title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

function ChartFallback({ className }: { className: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-md bg-muted/40 motion-reduce:animate-none", className)} />
}

/** XTB availability gates every suggestion, so switching it on asks for a check first. */
function XtbToggle({ inst }: { inst: InstrumentDetail }) {
  const update = useUpdateInstrument()
  const [confirming, setConfirming] = useState(false)
  const save = (value: boolean) => update.mutate({ id: inst.id, patch: { xtb_available: value } })

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          role="switch"
          aria-checked={inst.xtb_available}
          aria-labelledby="xtb-label"
          disabled={update.isPending}
          onClick={() => (inst.xtb_available ? save(false) : setConfirming(true))}
          className={cn(
            "relative h-5 w-9 shrink-0 rounded-full border transition-colors disabled:opacity-60",
            inst.xtb_available ? "border-brass bg-brass" : "border-input bg-secondary",
          )}
        >
          <span aria-hidden className={cn(
            "absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full transition-[left]",
            inst.xtb_available ? "left-[1.1rem] bg-primary-foreground" : "left-0.5 bg-muted-foreground",
          )} />
        </button>
        <span id="xtb-label" className="text-sm">
          Available on my XTB account
        </span>
      </div>
      {update.isError && (
        <p role="alert" className="max-w-sm text-[0.8125rem] text-destructive first-letter:uppercase">
          {update.error.message}
        </p>
      )}
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogTitle>Mark {inst.symbol} as available?</DialogTitle>
          <DialogDescription>
            Confirm you checked this instrument is available on your XTB account. Ideas and deposit plans only ever
            use instruments marked available.
          </DialogDescription>
          <DialogFooter>
            <DialogClose asChild><Button variant="ghost">Cancel</Button></DialogClose>
            <Button onClick={() => { save(true); setConfirming(false) }}>Yes, I checked it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function WatchlistToggle({ inst }: { inst: InstrumentDetail }) {
  const update = useUpdateInstrument()
  const on = inst.on_watchlist
  return (
    <div className="flex flex-col gap-1.5">
      <Button
        variant="outline"
        size="sm"
        aria-pressed={on}
        disabled={update.isPending}
        onClick={() => update.mutate({ id: inst.id, patch: { on_watchlist: !on } })}
        className="self-start"
      >
        <Star aria-hidden className={cn(on && "fill-brass text-brass")} />
        {on ? "On watchlist" : "Add to watchlist"}
      </Button>
      {update.isError && <p role="alert" className="text-[0.8125rem] text-destructive first-letter:uppercase">{update.error.message}</p>}
    </div>
  )
}

function Facts({ inst }: { inst: InstrumentDetail }) {
  const facts: [string, string, TermKey?][] = [
    ["Type", typeLabel(inst.type), inst.type === "etf" ? "etf" : undefined],
    ["Theme", themeLabel(inst.theme)],
    ["Exchange", inst.exchange || "—"],
    ["Currency", inst.currency, inst.currency === "GBp" ? "gbp" : undefined],
    ["TER", inst.ter === null ? "—" : formatPct(inst.ter, { digits: 2 }), "ter"],
    ["Domicile", inst.domicile ?? "—", "domicile"],
    ["Income", distributionLabel(inst.accumulating), "accumulating"],
    ["UCITS", inst.ucits ? "Yes" : "No", "ucits"],
  ]
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
      {facts.map(([k, v, term]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{term ? <Term k={term}>{k}</Term> : k}</dt>
          <dd className="truncate text-sm font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

const COMPONENT_LABEL: Record<string, ReactNode> = {
  trend: <>Price against its <Term k="sma200">200-day average</Term></>,
  drawdown: <>Drop from its <Term k="high52">52-week high</Term></>,
  pe: <Term k="pe_history">P/E against its own history</Term>,
}

function Cheapness({ inst }: { inst: InstrumentDetail }) {
  const { score, components, price_only: priceOnly } = inst.cheapness
  const peSpan = inst.cheapness.pe_history ?? null
  const keys = Object.keys(COMPONENT_LABEL)
  return (
    <Panel id="cheapness" title="Cheapness" term="cheapness" aside={priceOnly && <PriceOnlyTag />}>
      {score === null ? (
        <p className="text-sm text-muted-foreground">Not enough price history to score yet.</p>
      ) : (
        <p className="flex items-baseline gap-2">
          <span className="font-display text-[2.5rem] leading-none font-semibold tabular">{Math.round(score)}</span>
          <span className="text-sm text-muted-foreground">of 100. Higher means cheaper against its own history.</span>
        </p>
      )}
      <ul className="flex flex-col gap-3" aria-label="Cheapness components">
        {keys.map((k) => {
          const v = components[k]
          return (
            <li key={k} className="flex flex-col gap-1 text-sm">
              <span className="flex items-baseline justify-between gap-3">
                <span className={cn(v == null && "text-muted-foreground")}>{COMPONENT_LABEL[k]}</span>
                <span className="tabular">{v == null ? "—" : Math.round(v)}</span>
              </span>
              {k === "pe" && peSpan && (
                <span className="text-xs text-muted-foreground tabular">
                  P/E history {formatDate(peSpan.from)} – {formatDate(peSpan.to)}, {peSpan.points} snapshots
                  {v == null && " (needs at least 2 years)"}
                </span>
              )}
              {v == null ? (
                !(k === "pe" && peSpan) && (
                  <span className="text-xs text-muted-foreground">
                    {k === "pe" ? (inst.type === "etf" ? "Not used for funds." : "No usable P/E history.") : "Not enough history."}
                  </span>
                )
              ) : (
                <span aria-hidden className="h-1 overflow-hidden rounded-full bg-secondary">
                  <span className="block h-full rounded-full bg-brass/70" style={{ width: `${Math.min(100, Math.max(0, v))}%` }} />
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {priceOnly && score !== null && <p className="text-xs text-muted-foreground">{PRICE_ONLY_HELP}</p>}
    </Panel>
  )
}

function money(v: unknown, currency: string): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—"
  const abs = Math.abs(v)
  if (abs >= 1e9) return `${formatNumber(v / 1e9, 1)} bn ${currency}`
  if (abs >= 1e6) return `${formatNumber(v / 1e6, 1)} m ${currency}`
  return `${formatNumber(v, 0)} ${currency}`
}

const num = (v: unknown) => (typeof v === "number" ? v : null)

function Fundamentals({ inst }: { inst: InstrumentDetail }) {
  const f = inst.fundamentals
  const rows: [string, string, number | null, TermKey][] = [
    ["P/E (trailing)", formatNumber(num(f.pe_ttm), 1), null, "pe"],
    ["Revenue growth, year on year", formatPct(num(f.revenue_growth_yoy), { fraction: true, signed: true }), num(f.revenue_growth_yoy), "revenue_growth"],
    ["Gross margin", formatPct(num(f.gross_margin), { fraction: true }), null, "gross_margin"],
    ["Operating margin", formatPct(num(f.operating_margin), { fraction: true }), null, "operating_margin"],
    ["Free cash flow", money(f.free_cash_flow, inst.currency), num(f.free_cash_flow), "free_cash_flow"],
    ["Market cap", money(f.market_cap, inst.currency), null, "market_cap"],
  ]
  const empty = Object.values(f).every((v) => v === null || v === undefined)
  return (
    <Panel id="fundamentals" title="Fundamentals"
           aside={inst.fundamentals_as_of && <span className="text-xs text-muted-foreground tabular">As of {formatDate(inst.fundamentals_as_of)}</span>}>
      {inst.type === "etf" ? (
        <p className="text-sm text-muted-foreground">Funds have no company fundamentals. This ETF is judged on price alone.</p>
      ) : empty ? (
        <p className="text-sm text-muted-foreground">No fundamentals stored yet. They load with the daily data refresh.</p>
      ) : (
        <dl className="divide-y text-sm">
          {rows.map(([k, v, tone, term]) => (
            <div key={k} className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
              <dt className="text-muted-foreground"><Term k={term}>{k}</Term></dt>
              <dd className={cn("tabular", tone !== null && { gain: "text-gain", loss: "text-loss", neutral: "" }[toneOf(tone)])}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
  )
}

const STATUS_LABEL: Record<Signal["status"], string> = { new: "New", seen: "Seen", dismissed: "Dismissed", acted: "Acted on" }

function reasonOf(s: Signal): string | null {
  const reasons = s.payload.reasons
  return Array.isArray(reasons) && typeof reasons[0] === "string" ? reasons[0] : null
}

function SignalHistory({ instrumentId, available }: { instrumentId: number; available: boolean }) {
  const signals = useInstrumentSignals(instrumentId)
  const backtests = useBacktests()
  const history = signals.data ?? []
  const fired = [...new Set(history.map((s) => s.detector))]

  return (
    <Panel id="signals" title="Signal history">
      {!available && (
        <p className="text-[0.8125rem] text-muted-foreground">
          This instrument isn't marked available on XTB, so its signals aren't suggested as ideas.
        </p>
      )}
      {signals.isPending ? (
        <ChartFallback className="h-20" />
      ) : signals.isError ? (
        <p role="alert" className="text-sm text-warn">Couldn't load signals: {signals.error.message}.</p>
      ) : history.length === 0 ? (
        <p className="text-sm text-muted-foreground">No signals for this instrument yet.</p>
      ) : (
        <ul aria-label="Signals for this instrument" className="-mx-4 divide-y border-y sm:-mx-5">
          {history.map((s) => {
            const reason = reasonOf(s)
            return (
              <li key={s.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                <ScorePill score={s.score} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                    {s.label}
                    {s.payload.price_only === true && <PriceOnlyTag />}
                    <span className="text-xs font-normal text-muted-foreground">
                      {STATUS_LABEL[s.status]}<span className="tabular sm:hidden">, {formatDate(s.date)}</span>
                    </span>
                  </p>
                  {reason && <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{reason}</p>}
                </div>
                <span className="mt-0.5 hidden shrink-0 text-xs text-muted-foreground tabular sm:block">{formatDate(s.date)}</span>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-col gap-2 pt-2">
        <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold">
          How each <Term k="detector">detector</Term> has done <TermHint k="backtest" /> <PriceOnlyTag />
        </h3>
        <p className="max-w-prose text-[0.8125rem] text-muted-foreground">
          Every past signal across your universe, tested on stored prices (the price-based part of each detector). The
          top figure is how often the price was higher after that time (<Term k="hit_rate">hit rate</Term>); below it
          is the <Term k="avg_return">average change</Term>. Past results
          don't predict future ones.
        </p>
      </div>
      {backtests.isPending ? (
        <ChartFallback className="h-40" />
      ) : backtests.isError ? (
        <p role="alert" className="text-sm text-warn">Couldn't load backtests: {backtests.error.message}.</p>
      ) : (
        <BacktestTable backtests={backtests.data} highlight={fired} />
      )}
      <Disclaimer />
    </Panel>
  )
}

function InstrumentPage({ inst }: { inst: InstrumentDetail }) {
  const [range, setRange] = useState<PriceRange>("1Y")
  const prices = usePrices(inst.id, range)
  const dashboard = useDashboard()
  const trades = useTrades({ instrument_id: inst.id })
  const chartTrades = useMemo(() => (trades.data ?? []).map((t) => ({ date: t.date, side: t.side === "sell" ? "sell" as const : "buy" as const, qty: t.qty })), [trades.data])
  const lastDate = prices.data?.at(-1)?.date ?? null

  return (
    <>
      <div className="flex flex-col gap-4">
        <Link to="/explore" className="inline-flex items-center gap-1.5 self-start text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />Explore
        </Link>
        <PageHeader
          title={inst.name}
          description={<><span className="font-medium text-foreground">{inst.symbol}</span>{inst.exchange && ` on ${inst.exchange}`}, quoted in {inst.currency}</>}
          actions={prices.isSuccess || prices.isError
            ? <FreshnessBadge dataAsOf={lastDate} sources={dashboard.data?.sources} />
            : undefined}
        />
        <WhyConsider data={inst.case} />
      </div>

      <section aria-label="Details and settings" className="flex flex-col gap-5 rounded-lg border bg-card p-4 sm:p-5 lg:flex-row lg:items-start lg:justify-between">
        <Facts inst={inst} />
        <div className="flex flex-col gap-3 lg:min-w-64 lg:border-l lg:pl-5">
          <XtbToggle inst={inst} />
          {inst.type === "etf" && !inst.ucits && (
            <p className="max-w-sm text-[0.8125rem] text-muted-foreground">
              Not a <Term k="ucits">UCITS</Term> fund, so EU retail clients can't buy it. It is never suggested.
            </p>
          )}
          <WatchlistToggle inst={inst} />
        </div>
      </section>

      <YourPosition inst={inst} />

      <section aria-labelledby="price-heading" className="flex min-w-0 flex-col gap-3 rounded-lg border border-brass/25 bg-card p-4 sm:p-5">
        <h2 id="price-heading" className="sr-only">Price</h2>
        <Suspense fallback={<ChartFallback className="h-[26rem] sm:h-[32rem]" />}>
          <PriceChart instrumentId={inst.id} currency={inst.currency} range={range} onRangeChange={setRange} trades={chartTrades} />
        </Suspense>
      </section>

      <Panel id="drawdown" title="Drawdown" term="drawdown"
             aside={<span className="text-xs text-muted-foreground">Below the trailing 52-week high</span>}>
        {prices.data ? (
          <Suspense fallback={<ChartFallback className="h-48" />}>
            <DrawdownChart rows={prices.data} />
          </Suspense>
        ) : (
          <ChartFallback className="h-48" />
        )}
      </Panel>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 md:grid-cols-2">
        <Cheapness inst={inst} />
        <Fundamentals inst={inst} />
      </div>

      <SignalHistory instrumentId={inst.id} available={inst.xtb_available} />
    </>
  )
}

export default function Instrument() {
  const id = Number(useParams().id)
  const instrument = useInstrument(id)

  if (!Number.isFinite(id) || (instrument.error as { status?: number } | null)?.status === 404) {
    return (
      <div className="flex flex-col items-start gap-3">
        <PageHeader title="Instrument not found" description="It isn't in your universe. It may have been removed." />
        <Link to="/explore" className="text-sm text-brass hover:underline">Back to Explore</Link>
      </div>
    )
  }
  if (instrument.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
        <span className="text-warn">Couldn't load this instrument: {instrument.error.message}.</span>
        <Button size="sm" variant="outline" onClick={() => void instrument.refetch()}>Retry</Button>
      </div>
    )
  }
  if (!instrument.data) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <span className="sr-only">Loading instrument…</span>
        <ChartFallback className="h-20" />
        <ChartFallback className="h-[28rem]" />
      </div>
    )
  }
  return <InstrumentPage inst={instrument.data} />
}
