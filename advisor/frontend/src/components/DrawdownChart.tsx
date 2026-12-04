import { useEffect, useRef } from "react"
import { AreaSeries, type AutoscaleInfo, createChart, type Time } from "lightweight-charts"
import { baseChartOptions, type ChartColours, useChartColours, withAlpha } from "@/lib/chartTheme"
import { formatPct } from "@/lib/format"
import type { PricePoint } from "@/lib/types"

function drawDrawdown(el: HTMLElement, rows: PricePoint[], c: ChartColours) {
  const chart = createChart(el, {
    ...baseChartOptions(c),
    handleScroll: false,
    handleScale: false,
  })
  const area = chart.addSeries(AreaSeries, {
    lineColor: c.loss, lineWidth: 1, topColor: withAlpha(c.loss, 0.04), bottomColor: withAlpha(c.loss, 0.28),
    invertFilledArea: true, priceLineVisible: false,
    priceFormat: { type: "custom", formatter: (v: number) => formatPct(v, { digits: 0 }), minMove: 0.1 },
    autoscaleInfoProvider: (base: () => AutoscaleInfo | null) => {
      const r = base()
      return r?.priceRange ? { ...r, priceRange: { minValue: r.priceRange.minValue, maxValue: 0 } } : r
    },
  })
  // Drawn below zero: a fall of 12 % from the trailing high is plotted at −12.
  area.setData(rows.flatMap((r) => (r.drawdown === null ? [] : [{ time: r.date as Time, value: -r.drawdown }])))
  chart.timeScale().fitContent()
  return chart
}

/** How far the price sat below its trailing one-year high, over the chosen range. */
export function DrawdownChart({ rows }: { rows: PricePoint[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const colours = useChartColours()
  const values = rows.flatMap((r) => (r.drawdown === null ? [] : [r.drawdown]))
  const deepest = values.length ? Math.max(...values) : null
  const current = values.at(-1) ?? null

  useEffect(() => {
    if (!ref.current || values.length === 0) return
    const chart = drawDrawdown(ref.current, rows, colours)
    return () => chart.remove()
  }, [rows, colours, values.length])

  if (values.length === 0) {
    return <p className="text-sm text-muted-foreground">No drawdown to show until prices are loaded.</p>
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <div className="flex items-baseline gap-2">
          <dt className="text-muted-foreground">Now</dt>
          <dd className="font-medium tabular">{current ? `−${formatPct(current)}` : "At its high"}</dd>
        </div>
        <div className="flex items-baseline gap-2">
          <dt className="text-muted-foreground">Deepest in range</dt>
          <dd className="font-medium tabular">{deepest ? `−${formatPct(deepest)}` : "—"}</dd>
        </div>
      </dl>
      <div
        ref={ref}
        role="img"
        aria-label={`Drawdown from the trailing one-year high: now ${formatPct(current)}, deepest ${formatPct(deepest)}.`}
        className="h-40 w-full"
      />
    </div>
  )
}
