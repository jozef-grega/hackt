import { formatDate, formatPct } from "@/lib/format"
import { toneOf } from "@/lib/tone"
import type { Backtest } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Term } from "@/components/Term"
import { isTermKey } from "@/lib/glossary"

/** Backtest horizons are trading days; shown as calendar months. */
const HORIZONS = [
  { key: "21", label: "1 month" },
  { key: "63", label: "3 months" },
  { key: "126", label: "6 months" },
  { key: "252", label: "12 months" },
] as const

const TONE = { gain: "text-gain", loss: "text-loss", neutral: "text-muted-foreground" }

function hasHistory(b: Backtest): boolean {
  return (b.signals ?? 0) > 0 && HORIZONS.some((h) => b.hit_rate[h.key] != null)
}

function Cell({ hit, avg }: { hit: number | null | undefined; avg: number | null | undefined }) {
  if (hit == null) {
    return <td className="px-3 py-2.5 text-right text-xs text-muted-foreground last:pr-4 sm:last:pr-5">Not enough history</td>
  }
  return (
    <td className="px-3 py-2.5 text-right tabular last:pr-4 sm:last:pr-5">
      <span className="block font-medium">{formatPct(hit, { fraction: true, digits: 0 })}</span>
      <span className={cn("block text-xs", TONE[toneOf(avg)])}>{formatPct(avg, { fraction: true, signed: true })}</span>
    </td>
  )
}

interface BacktestTableProps {
  backtests: Backtest[]
  /** Detectors that have fired for the instrument on screen; listed first and marked. */
  highlight?: string[]
}

/**
 * Per detector, over every past signal in the stored history: how often the price was higher
 * after 1, 3, 6 and 12 months (hit rate), and the average change.
 */
export function BacktestTable({ backtests, highlight = [] }: BacktestTableProps) {
  const rows = [...backtests].sort(
    (a, b) => Number(highlight.includes(b.detector)) - Number(highlight.includes(a.detector)))
  return (
    <div className="-mx-4 overflow-x-auto sm:-mx-5">
      <table className="w-full min-w-[36rem] text-sm">
        <caption className="sr-only">Backtest results per detector: hit rate and average return after each horizon</caption>
        <thead>
          <tr className="border-y text-xs text-muted-foreground">
            <th scope="col" className="px-4 py-2 text-left font-medium sm:pl-5"><Term k="detector">Detector</Term></th>
            <th scope="col" className="px-3 py-2 text-right font-medium"><Term k="signal">Signals</Term></th>
            {HORIZONS.map((h) => (
              <th key={h.key} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap last:pr-4 sm:last:pr-5"><Term k="hit_rate">{h.label}</Term></th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((b) => (
            <tr key={b.detector} data-detector={b.detector}>
              <th scope="row" className="px-4 py-2.5 text-left font-medium sm:pl-5">
                <span className="block">{isTermKey(b.detector) ? <Term k={b.detector}>{b.label}</Term> : b.label}</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {highlight.includes(b.detector) ? "Has fired here" : b.first_date
                    ? `${formatDate(b.first_date)} – ${formatDate(b.last_date)}` : "No signals yet"}
                </span>
              </th>
              <td className="px-3 py-2.5 text-right tabular">{b.signals ?? "–"}</td>
              {b.computed_at === null ? (
                <td colSpan={HORIZONS.length} className="px-4 py-2.5 text-right text-muted-foreground sm:pr-5">
                  Backtest not computed yet
                </td>
              ) : hasHistory(b) ? (
                HORIZONS.map((h) => <Cell key={h.key} hit={b.hit_rate[h.key]} avg={b.avg_return[h.key]} />)
              ) : (
                <td colSpan={HORIZONS.length} className="px-4 py-2.5 text-right text-muted-foreground sm:pr-5">
                  Not enough history
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
