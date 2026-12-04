import { Link } from "react-router"
import { OrderTicket } from "@/components/OrderTicket"
import { PriceOnlyTag } from "@/components/PriceOnlyTag"
import { ScorePill } from "@/components/ScorePill"
import { Button } from "@/components/ui/button"
import { formatDate, formatEur, formatNumber, formatPct } from "@/lib/format"
import { BUY_DETECTORS, SELL_DETECTORS } from "@/lib/labels"
import { toneOf } from "@/lib/tone"
import type { Signal, SignalStatus } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Term, TermHint } from "@/components/Term"
import { isTermKey, type TermKey } from "@/lib/glossary"

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {})

const STATUS_LABEL: Record<SignalStatus, string> = { new: "New", seen: "Seen", dismissed: "Dismissed", acted: "Acted on" }

/** Horizons are trading days; shown as months. */
const HORIZONS: [string, string][] = [["21", "1 month"], ["63", "3 months"], ["126", "6 months"], ["252", "12 months"]]

type MetricFormat = (v: number) => string
const METRICS: [string, string, MetricFormat, TermKey?][] = [
  ["drawdown_pct", "Below its 52-week high", (v) => formatPct(v), "high52"],
  ["pct_below_sma200", "Below its 200-day average", (v) => formatPct(v), "sma200"],
  ["rsi", "RSI (14 days)", (v) => formatNumber(v, 0), "rsi"],
  ["volume_ratio", "Volume against its average", (v) => `${formatNumber(v, 1)}×`, "volume"],
  ["pe_now", "P/E", (v) => formatNumber(v, 1), "pe"],
  ["pe_percentile", "P/E against its own history", (v) => `lowest ${formatPct(Math.max(v, 1), { digits: 0 })}`, "pe_history"],
  ["cheapness", "Cheapness", (v) => `${formatNumber(v, 0)} of 100`, "cheapness"],
  ["revenue_growth_yoy", "Revenue growth, year on year", (v) => formatPct(v, { fraction: true, signed: true }), "revenue_growth"],
  ["operating_margin", "Operating margin", (v) => formatPct(v, { fraction: true }), "operating_margin"],
  ["drift_pp", "Off target", (v) => `${formatNumber(v, 1)} pp`, "drift"],
  ["days_to_tax_free", "Days until tax-free", (v) => formatNumber(v, 0), "tax_free"],
  ["unrealised_gain_eur", "Unrealised gain", (v) => formatEur(v, { signed: true }), "unrealised"],
  ["estimated_tax_eur", "Estimated tax if sold now", (v) => formatEur(v)],
  // Risk: every suggestion shows its downside.
  ["annual_volatility", "Volatility, a year", (v) => formatPct(v, { fraction: true, digits: 0 }), "volatility"],
  ["max_drawdown", "Deepest fall on record", (v) => formatPct(-v, { digits: 0 }), "max_drawdown"],
]

/** Stop, current price and target on one scale, so the downside is as visible as the upside. */
function LevelStrip({ price, target, stop, currency }: {
  price: number; target: number | null; stop: number | null; currency: string
}) {
  const lo = Math.min(price, stop ?? price, target ?? price)
  const hi = Math.max(price, stop ?? price, target ?? price)
  const span = hi - lo || 1
  const at = (v: number) => `${((v - lo) / span) * 100}%`
  const change = (v: number) => formatPct((v / price - 1) * 100, { signed: true })
  return (
    <figure aria-label="Price levels" className="flex flex-col gap-2 rounded-md border bg-background/40 px-3 pt-3 pb-2.5">
      <div aria-hidden className="relative mx-1 h-1.5 rounded-full bg-secondary">
        {stop !== null && (
          <span className="absolute inset-y-0 rounded-l-full bg-loss/55" style={{ left: at(Math.min(stop, price)), width: `${(Math.abs(price - stop) / span) * 100}%` }} />
        )}
        {target !== null && (
          <span className="absolute inset-y-0 rounded-r-full bg-gain/55" style={{ left: at(Math.min(target, price)), width: `${(Math.abs(target - price) / span) * 100}%` }} />
        )}
        <span className="absolute top-1/2 h-3.5 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground" style={{ left: at(price) }} />
      </div>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        <div>
          <dt className="text-muted-foreground"><Term k="stop">Stop</Term></dt>
          <dd className="tabular">
            {stop === null ? "None" : <><span className="font-medium text-foreground">{formatNumber(stop)}</span><span className="ml-1 whitespace-nowrap text-loss">{change(stop)}</span></>}
          </dd>
        </div>
        <div className="text-center">
          <dt className="text-muted-foreground">Price at signal</dt>
          <dd className="font-medium tabular">{formatNumber(price)} <span className="font-normal text-muted-foreground">{currency}</span></dd>
        </div>
        <div className="text-right">
          <dt className="text-muted-foreground"><Term k="price_target">Target</Term></dt>
          <dd className="tabular">
            {target === null ? "None" : <><span className="font-medium text-foreground">{formatNumber(target)}</span><span className="ml-1 whitespace-nowrap text-gain">{change(target)}</span></>}
          </dd>
        </div>
      </dl>
    </figure>
  )
}

function Backtest({ backtest }: { backtest: Record<string, unknown> }) {
  const count = num(backtest.signals)
  const hit = obj(backtest.hit_rate)
  if (!count) {
    return <p className="text-xs text-muted-foreground">No past signals of this kind to test against yet.</p>
  }
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>
          How often the price was higher afterwards (<Term k="hit_rate">hit rate</Term>), over {formatNumber(count, 0)} past
          signals of this kind
          {typeof backtest.first_date === "string" && <> since <span className="whitespace-nowrap">{formatDate(backtest.first_date)}</span></>}
        </span>
        <TermHint k="backtest" />
        <PriceOnlyTag />
      </p>
      <dl className="grid grid-cols-4 gap-2">
        {HORIZONS.map(([h, label]) => {
          const v = num(hit[h])
          return (
            <div key={h} className="min-w-0">
              <dt className="truncate text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm font-medium tabular">{v === null ? "—" : formatPct(v, { fraction: true, digits: 0 })}</dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}

interface SignalCardProps {
  signal: Signal
  /** Listing currency of the signal's instrument, when known. */
  currency: string | null
  /** A trade was recorded from this idea, even if its status hasn't caught up yet. */
  recorded?: boolean
  onStatus: (status: SignalStatus) => void
  onTrade: () => void
  busy?: boolean
}

export function SignalCard({ signal, currency, recorded = false, onStatus, onTrade, busy }: SignalCardProps) {
  const p = signal.payload
  const metrics: Record<string, unknown> = { ...obj(p.metrics), ...("estimated_tax_eur" in p ? { estimated_tax_eur: p.estimated_tax_eur } : {}),
                    ...("unrealised_gain_eur" in p ? { unrealised_gain_eur: p.unrealised_gain_eur } : {}) }
  const reasons = Array.isArray(p.reasons) ? p.reasons.filter((r): r is string => typeof r === "string") : []
  const price = num(metrics.price) ?? num(p.price)
  const target = num(p.exit_target) ?? num(p.target_price)
  const stop = num(p.stop) ?? num(p.stop_price)
  const afterTax = num(p.after_tax_eur)
  const note = typeof p.analyst_note === "string" && p.analyst_note.trim() ? p.analyst_note : null
  const shown = METRICS.filter(([k]) => num(metrics[k]) !== null)
  const inst = signal.instrument
  const tradeLabel = !inst || signal.status === "acted" || recorded ? null
    : BUY_DETECTORS.has(signal.detector) ? "I bought this"
    : SELL_DETECTORS.has(signal.detector) ? "I sold this" : null
  const headingId = `signal-${signal.id}`

  return (
    <article aria-labelledby={headingId}
             className={cn("flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4 sm:p-5",
                           signal.status === "new" && "border-brass/30")}>
      <header className="flex items-start gap-3">
        <span className="mt-1 flex shrink-0 items-center gap-1">
          <ScorePill score={signal.score} />
          <TermHint k="score" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={headingId} className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold leading-snug">
            {inst ? (
              <Link to={`/instrument/${inst.id}`} className="hover:underline">{inst.symbol}</Link>
            ) : "Portfolio"}
            <span className="text-base font-medium">
              {isTermKey(signal.detector) ? <Term k={signal.detector}>{signal.label}</Term> : signal.label}
            </span>
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted-foreground">
            {inst && <span className="truncate">{inst.name}</span>}
            {p.price_only === true && <PriceOnlyTag />}
            <span className={cn(signal.status === "new" && "font-medium text-brass")}>{STATUS_LABEL[signal.status]}</span>
            <span className="tabular">{formatDate(signal.date)}</span>
          </p>
        </div>
      </header>

      {reasons.length > 0 && (
        <ul aria-label="Reasons" className="flex list-disc flex-col gap-1 pl-5 text-sm leading-relaxed marker:text-muted-foreground">
          {reasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}

      {price !== null && (target !== null || stop !== null) && (
        <LevelStrip price={price} target={target} stop={stop} currency={currency ?? ""} />
      )}

      {signal.order && (
        <OrderTicket order={signal.order} levels={!(price !== null && (target !== null || stop !== null))} />
      )}

      {afterTax !== null && (
        <p className="text-sm">
          {/* The position size is the setting at the time the signal fired, so it isn't restated here. */}
          <span className="text-muted-foreground"><Term k="after_tax">Hypothetical position — after estimated tax if sold at target</Term>:</span>{" "}
          <span className={cn("font-semibold tabular", { gain: "text-gain", loss: "text-loss", neutral: "" }[toneOf(afterTax)])}>
            {formatEur(afterTax, { signed: true })}
          </span>
        </p>
      )}

      {shown.length > 0 && (
        <dl aria-label="Key figures" className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
          {shown.map(([k, label, fmt, term]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{term ? <Term k={term}>{label}</Term> : label}</dt>
              <dd className="text-sm font-medium tabular">{fmt(num(metrics[k]) as number)}</dd>
            </div>
          ))}
        </dl>
      )}

      {typeof p.backtest === "object" && p.backtest !== null && <Backtest backtest={obj(p.backtest)} />}

      {note && (
        <blockquote className="border-l-2 border-brass/50 pl-3 text-sm text-muted-foreground">
          <p className="mb-0.5 text-xs font-medium text-foreground">Analyst note</p>
          {note}
        </blockquote>
      )}

      <footer className="flex flex-wrap items-center gap-2 border-t pt-3">
        {tradeLabel && <Button size="sm" onClick={onTrade} disabled={busy}>{tradeLabel}</Button>}
        {recorded && signal.status !== "acted" && <span className="text-[0.8125rem] font-medium text-gain">Trade recorded</span>}
        {signal.status === "new" && <Button size="sm" variant="outline" onClick={() => onStatus("seen")} disabled={busy}>Mark seen</Button>}
        {(signal.status === "new" || signal.status === "seen") && (
          <Button size="sm" variant="ghost" onClick={() => onStatus("dismissed")} disabled={busy}>Dismiss</Button>
        )}
        {signal.status === "dismissed" && <Button size="sm" variant="outline" onClick={() => onStatus("seen")} disabled={busy}>Restore</Button>}
      </footer>
    </article>
  )
}
