import { useEffect, useRef, useState } from "react"
import {
  AreaSeries, CandlestickSeries, createChart, createSeriesMarkers, HistogramSeries, LineSeries, LineStyle,
  type Time,
} from "lightweight-charts"
import { Button } from "@/components/ui/button"
import { usePrices } from "@/hooks/queries"
import { baseChartOptions, type ChartColours, useChartColours, withAlpha } from "@/lib/chartTheme"
import { formatDate, formatNumber, formatPct } from "@/lib/format"
import { type ChartTrade, tradeMarkers } from "@/lib/position"
import { toneOf } from "@/lib/tone"
import type { PricePoint, PriceRange } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Term } from "@/components/Term"

const RANGES: PriceRange[] = ["1M", "6M", "1Y", "5Y", "MAX"]

const RANGE_NAME: Record<PriceRange, string> = {
  "1M": "one month", "6M": "six months", "1Y": "one year", "5Y": "five years", MAX: "all stored history",
}

const RSI_BANDS = [70, 30]

/** True when every priced row has open, high and low too, so candles can be drawn. */
function hasOhlc(rows: PricePoint[]): boolean {
  const priced = rows.filter((r) => r.close !== null)
  return priced.length > 0 && priced.every((r) => r.open !== null && r.high !== null && r.low !== null)
}

/** `{time, value}` points for one column, skipping rows where it is undefined. */
function points(rows: PricePoint[], pick: (r: PricePoint) => number | null) {
  const out: { time: Time; value: number }[] = []
  for (const r of rows) {
    const value = pick(r)
    if (value !== null && Number.isFinite(value)) out.push({ time: r.date as Time, value })
  }
  return out
}

/** Up or down day: close against open, or against the previous close when there is no open; neutral if unknown. */
function volumeColour(r: PricePoint, previousClose: number | null, c: ChartColours): string {
  const base = r.open ?? previousClose
  if (r.close === null || base === null) return c.muted
  return r.close >= base ? c.gain : c.loss
}

function drawPriceChart(el: HTMLElement, rows: PricePoint[], c: ChartColours, trades: ChartTrade[]) {
  const chart = createChart(el, baseChartOptions(c))
  const price = { type: "custom" as const, formatter: (p: number) => formatNumber(p), minMove: 0.01 }
  const line = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: price }

  if (hasOhlc(rows)) {
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: c.gain, downColor: c.loss, wickUpColor: c.gain, wickDownColor: c.loss, borderVisible: false,
      priceLineColor: c.muted, priceFormat: price,
    })
    candles.setData(rows.filter((r) => r.close !== null).map((r) => ({
      time: r.date as Time, open: r.open as number, high: r.high as number, low: r.low as number, close: r.close as number,
    })))
    if (trades.length) createSeriesMarkers(candles, tradeMarkers(rows, trades, c))
  } else {
    const area = chart.addSeries(AreaSeries, {
      lineColor: c.text, lineWidth: 2, topColor: withAlpha(c.text, 0.14), bottomColor: withAlpha(c.text, 0),
      priceLineColor: c.muted, priceFormat: price,
    })
    area.setData(points(rows, (r) => r.close))
    if (trades.length) createSeriesMarkers(area, tradeMarkers(rows, trades, c))
  }
  chart.priceScale("right").applyOptions({ scaleMargins: { top: 0.08, bottom: 0.24 } })

  chart.addSeries(LineSeries, { ...line, color: c.blue, lineWidth: 1 }).setData(points(rows, (r) => r.sma50))
  chart.addSeries(LineSeries, { ...line, color: c.brass, lineWidth: 2 }).setData(points(rows, (r) => r.sma200))

  const volume = chart.addSeries(HistogramSeries, {
    priceScaleId: "volume", priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false,
  })
  chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
  volume.setData(rows.flatMap((r, i) => (r.volume === null ? [] : [{
    time: r.date as Time,
    value: r.volume,
    color: withAlpha(volumeColour(r, rows[i - 1]?.close ?? null, c), 0.3),
  }])))

  const rsi = chart.addSeries(LineSeries, {
    ...line, color: c.violet, lineWidth: 1,
    priceFormat: { type: "custom", formatter: (p: number) => formatNumber(p, 0), minMove: 1 },
    autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
  }, 1)
  rsi.setData(points(rows, (r) => r.rsi14))
  for (const price of RSI_BANDS) {
    rsi.createPriceLine({ price, color: withAlpha(c.muted, 0.7), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" })
  }
  const [main, rsiPane] = chart.panes()
  main?.setStretchFactor(2.2)
  rsiPane?.setStretchFactor(1)

  chart.timeScale().fitContent()
  return chart
}

function Swatch({ className }: { className: string }) {
  return <span aria-hidden className={cn("inline-block h-0.5 w-3 rounded-full", className)} />
}

function Legend({ last }: { last: PricePoint }) {
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <div className="flex items-center gap-1.5">
        <Swatch className="bg-chart-2" /><dt><Term k="sma50">50-day average</Term></dt>
        <dd className="text-foreground tabular">{formatNumber(last.sma50)}</dd>
      </div>
      <div className="flex items-center gap-1.5">
        <Swatch className="h-[3px] bg-brass" /><dt><Term k="sma200">200-day average</Term></dt>
        <dd className="text-foreground tabular">{formatNumber(last.sma200)}</dd>
      </div>
      <div className="flex items-center gap-1.5">
        <Swatch className="bg-chart-4" /><dt><Term k="rsi">RSI (14)</Term></dt>
        <dd className="text-foreground tabular">{formatNumber(last.rsi14, 0)}</dd>
      </div>
      <div className="flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-2 w-1 rounded-[1px] bg-muted-foreground/40" /><dt><Term k="volume">Volume</Term></dt>
      </div>
    </dl>
  )
}

function Canvas({ rows, label, trades }: { rows: PricePoint[]; label: string; trades: ChartTrade[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const colours = useChartColours()

  // Rebuilt when the data or the theme changes; disposed on unmount.
  useEffect(() => {
    if (!ref.current) return
    const chart = drawPriceChart(ref.current, rows, colours, trades)
    return () => chart.remove()
  }, [rows, colours, trades])

  return <div ref={ref} role="img" aria-label={label} className="h-[22rem] w-full sm:h-[28rem]" />
}

interface PriceChartProps {
  instrumentId: number
  /** Listing currency; prices are not converted. */
  currency: string
  /** Controlled range; leave out to let the chart keep its own. */
  range?: PriceRange
  onRangeChange?: (range: PriceRange) => void
  /** Your own buys and sells, marked on the chart. */
  trades?: ChartTrade[]
}

const NO_TRADES: ChartTrade[] = []

/** Price (candles, or a line when there is no OHLC), 50/200-day averages, volume and an RSI pane. */
export function PriceChart({ instrumentId, currency, range: controlled, onRangeChange, trades = NO_TRADES }: PriceChartProps) {
  const [own, setOwn] = useState<PriceRange>("1Y")
  const range = controlled ?? own
  const prices = usePrices(instrumentId, range)
  const rows = prices.data ?? []
  const priced = rows.filter((r) => r.close !== null)
  const first = priced[0]
  const last = priced.at(-1)
  const change = first && last && first.close ? (last.close as number) / first.close - 1 : null

  const pick = (r: PriceRange) => {
    setOwn(r)
    onRangeChange?.(r)
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {last ? (
            <p className="flex flex-wrap items-baseline gap-x-2.5">
              <span className="font-display text-[2rem] leading-none font-semibold tabular">{formatNumber(last.close)}</span>
              <span className="text-sm text-muted-foreground">{currency}</span>
              {change !== null && (
                <span className={cn("text-sm font-medium tabular", {
                  gain: "text-gain", loss: "text-loss", neutral: "text-muted-foreground",
                }[toneOf(change)])}>
                  {formatPct(change, { fraction: true, signed: true })} over {RANGE_NAME[range]}
                </span>
              )}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Price in {currency}</p>
          )}
          {last && <p className="mt-1 text-xs text-muted-foreground tabular">Close of {formatDate(last.date)}</p>}
        </div>
        <div role="group" aria-label="Chart range" className="flex rounded-lg border bg-background p-0.5">
          {RANGES.map((r) => (
            <Button
              key={r}
              size="sm"
              variant="ghost"
              aria-pressed={r === range}
              onClick={() => pick(r)}
              className="h-7 min-w-10 tabular aria-pressed:bg-secondary aria-pressed:text-foreground text-muted-foreground"
            >
              {r}
            </Button>
          ))}
        </div>
      </div>

      {prices.isError && !prices.data ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
          <span className="text-warn">Couldn't load prices: {prices.error.message}.</span>
          <Button size="sm" variant="outline" onClick={() => void prices.refetch()}>Retry</Button>
        </div>
      ) : prices.isPending ? (
        <div aria-busy="true" className="h-[22rem] animate-pulse rounded-md bg-muted/40 motion-reduce:animate-none sm:h-[28rem]">
          <span className="sr-only">Loading prices…</span>
        </div>
      ) : priced.length === 0 ? (
        <p className="grid h-40 place-items-center rounded-md border border-dashed px-4 text-center text-sm text-muted-foreground">
          No price history yet. It appears after the next data refresh.
        </p>
      ) : (
        <>
          <Canvas
            rows={rows}
            trades={trades}
            label={`Price chart over ${RANGE_NAME[range]}: ${formatNumber(first?.close)} to ${formatNumber(last?.close)} ${currency}, with 50 and 200-day averages, volume and RSI${trades.length ? `, and your ${trades.length} trades marked` : ""}.`}
          />
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            {last && <Legend last={rows.at(-1) ?? last} />}
            <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer"
               className="text-[0.6875rem] text-muted-foreground hover:text-foreground hover:underline">
              Charts by TradingView
            </a>
          </div>
        </>
      )}
    </div>
  )
}
