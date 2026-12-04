import { useEffect, useMemo, useRef, useState } from "react"
import { AreaSeries, createChart, LineSeries, LineStyle, LineType, type Time } from "lightweight-charts"
import { Button } from "@/components/ui/button"
import { Term } from "@/components/Term"
import { usePortfolioHistory } from "@/hooks/queries"
import { baseChartOptions, type ChartColours, useChartColours, withAlpha } from "@/lib/chartTheme"
import { formatDate, formatEur, formatNumber, formatPct } from "@/lib/format"
import { toneOf } from "@/lib/tone"
import { type HistoryRange, inRange } from "@/lib/position"
import type { HistoryPoint } from "@/lib/types"
import { cn } from "@/lib/utils"

type Range = HistoryRange
const RANGES: Range[] = ["1M", "6M", "1Y", "ALL"]
const RANGE_NAME: Record<Range, string> = { "1M": "the last month", "6M": "six months", "1Y": "a year", ALL: "since your first trade" }

const TONE = { gain: "text-gain", loss: "text-loss", neutral: "text-muted-foreground" } as const

function draw(el: HTMLElement, points: HistoryPoint[], c: ChartColours) {
  const chart = createChart(el, baseChartOptions(c))
  const eur = { type: "custom" as const, formatter: (v: number) => `${formatNumber(v, 0)} €`, minMove: 1 }
  const value = chart.addSeries(AreaSeries, {
    lineColor: c.brass, lineWidth: 2, topColor: withAlpha(c.brass, 0.22), bottomColor: withAlpha(c.brass, 0),
    priceLineVisible: false, priceFormat: eur,
  })
  value.setData(points.flatMap((p) => (p.value_eur === null ? [] : [{ time: p.date as Time, value: p.value_eur }])))
  // What you put in only changes on trade days, so it's drawn as steps.
  const invested = chart.addSeries(LineSeries, {
    color: c.muted, lineWidth: 1, lineStyle: LineStyle.Dashed, lineType: LineType.WithSteps,
    priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: eur,
  })
  invested.setData(points.flatMap((p) => (p.invested_eur === null ? [] : [{ time: p.date as Time, value: p.invested_eur }])))
  chart.timeScale().fitContent()
  return chart
}

/**
 * What your investments were worth each day against the money in them: the whole portfolio, or one
 * instrument's position when `instrumentId` is given.
 */
export function ValueHistoryChart({ instrumentId, realised = false, figures = true }: {
  instrumentId?: number
  /** Also show gains already taken by selling. */
  realised?: boolean
  /** Show worth, invested and gain above the chart; off where the page already shows them. */
  figures?: boolean
}) {
  const history = usePortfolioHistory(instrumentId)
  const [range, setRange] = useState<Range>("ALL")
  const colours = useChartColours()
  const ref = useRef<HTMLDivElement>(null)
  const points = useMemo(() => inRange(history.data?.points ?? [], range), [history.data, range])
  const known = points.filter((p) => p.value_eur !== null && p.invested_eur !== null)
  const last = known.at(-1)
  const gain = last ? (last.value_eur as number) - (last.invested_eur as number) : null
  const gainPct = last && last.invested_eur ? (gain as number) / last.invested_eur : null

  useEffect(() => {
    if (!ref.current || known.length === 0) return
    const chart = draw(ref.current, points, colours)
    return () => chart.remove()
  }, [points, colours, known.length])

  if (history.isPending) {
    return <div aria-busy="true" className="h-64 animate-pulse rounded-md bg-muted/40 motion-reduce:animate-none" />
  }
  if (history.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="text-warn">Couldn't load the history: {history.error.message}.</span>
        <Button size="sm" variant="outline" onClick={() => void history.refetch()}>Retry</Button>
      </div>
    )
  }
  if ((history.data?.points.length ?? 0) === 0) {
    return <p className="text-sm text-muted-foreground">The chart starts with your first recorded trade.</p>
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {figures && <>
          <div>
            <dt className="text-xs text-muted-foreground">Worth{last && ` on ${formatDate(last.date)}`}</dt>
            <dd className="font-display text-xl font-semibold tabular">{formatEur(last?.value_eur)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground"><Term k="invested">Invested</Term></dt>
            <dd className="font-display text-xl font-semibold tabular">{formatEur(last?.invested_eur)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground"><Term k="unrealised">Gain</Term></dt>
            <dd className={cn("font-display text-xl font-semibold tabular", TONE[toneOf(gain)])}>
              {formatEur(gain, { signed: true })}
              {gainPct !== null && <span className="ml-1.5 text-sm font-medium">{formatPct(gainPct, { fraction: true, signed: true })}</span>}
            </dd>
          </div>
          </>}
          {realised && history.data?.realised_eur !== null && history.data?.realised_eur !== undefined && history.data.realised_eur !== 0 && (
            <div>
              <dt className="text-xs text-muted-foreground"><Term k="realised">Taken by selling</Term></dt>
              <dd className={cn("font-display text-xl font-semibold tabular", TONE[toneOf(history.data.realised_eur)])}>
                {formatEur(history.data.realised_eur, { signed: true })}
              </dd>
            </div>
          )}
        </dl>
        <div role="group" aria-label="History range" className="flex rounded-lg border bg-background p-0.5">
          {RANGES.map((r) => (
            <Button key={r} size="sm" variant="ghost" aria-pressed={r === range} onClick={() => setRange(r)}
                    className="h-7 min-w-10 tabular text-muted-foreground aria-pressed:bg-secondary aria-pressed:text-foreground">
              {r === "ALL" ? "All" : r}
            </Button>
          ))}
        </div>
      </div>

      {known.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No value to show for this period yet: prices or exchange rates for it haven't loaded.
        </p>
      ) : (
        <>
          <div ref={ref} role="img" className="h-64 w-full"
               aria-label={`Value over ${RANGE_NAME[range]}: ${formatEur(last?.value_eur)} now against ${formatEur(last?.invested_eur)} invested.`} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-3 rounded-full bg-brass" />Value</span>
            <span className="flex items-center gap-1.5"><span aria-hidden className="w-3 border-t border-dashed border-muted-foreground" />Invested (what you paid for what you still hold)</span>
          </div>
        </>
      )}
    </div>
  )
}
