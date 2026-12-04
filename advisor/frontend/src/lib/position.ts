// Small calculations behind the position views, kept apart from the components for testing.
import type { SeriesMarker, Time } from "lightweight-charts"
import type { ChartColours } from "@/lib/chartTheme"
import { formatQty } from "@/lib/format"
import type { Holding, HistoryPoint, PricePoint, TradeDetail } from "@/lib/types"

export type HistoryRange = "1M" | "6M" | "1Y" | "ALL"
const RANGE_DAYS: Record<HistoryRange, number | null> = { "1M": 31, "6M": 183, "1Y": 366, ALL: null }

/** Average price paid per unit of the units still held, in the listing currency, without fees. */
export function averageBuyPrice(holding: Holding, trades: TradeDetail[]): number | null {
  const byId = new Map(trades.map((t) => [t.id, t]))
  let qty = 0
  let paid = 0
  for (const lot of holding.lots) {
    const t = lot.trade_id === null ? undefined : byId.get(lot.trade_id)
    if (!t) return null
    qty += lot.qty_open
    paid += lot.qty_open * t.price
  }
  return qty > 0 ? paid / qty : null
}

/** Points on or after the range's first day; the whole history for ALL. */
export function inRange(points: HistoryPoint[], range: HistoryRange, today = new Date()): HistoryPoint[] {
  const days = RANGE_DAYS[range]
  if (days === null) return points
  const from = new Date(today)
  from.setDate(from.getDate() - days)
  const cut = from.toISOString().slice(0, 10)
  return points.filter((p) => p.date >= cut)
}

/** A trade drawn on the chart: the owner's own buys and sells. */
export interface ChartTrade {
  date: string
  side: "buy" | "sell"
  qty: number
}

/**
 * One marker per trade inside the shown range, on the trading day it happened (or the last one before it,
 * for a trade entered on a weekend). Buys sit under the bar, sells above it.
 */
export function tradeMarkers(rows: PricePoint[], trades: ChartTrade[], c: Pick<ChartColours, "gain" | "loss">): SeriesMarker<Time>[] {
  const days = rows.filter((r) => r.close !== null).map((r) => r.date)
  if (days.length === 0) return []
  const out: SeriesMarker<Time>[] = []
  for (const t of [...trades].sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.date < days[0]) continue
    let day = days[0]
    for (const d of days) {
      if (d > t.date) break
      day = d
    }
    const buy = t.side === "buy"
    out.push({
      time: day as Time, position: buy ? "belowBar" : "aboveBar", shape: buy ? "arrowUp" : "arrowDown",
      color: buy ? c.gain : c.loss, text: `${buy ? "Bought" : "Sold"} ${formatQty(t.qty)}`,
    })
  }
  return out
}

