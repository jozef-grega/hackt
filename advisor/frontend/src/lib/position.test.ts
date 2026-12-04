import { describe, expect, it } from "vitest"
import { averageBuyPrice, inRange, tradeMarkers } from "@/lib/position"
import type { Holding, HistoryPoint, PricePoint, TradeDetail } from "@/lib/types"

const trade = (id: number, price: number): TradeDetail => ({
  id, date: "2026-01-02", instrument: { id: 1, symbol: "X", name: "X" }, side: "buy", qty: 1, price, fees: 1, fx_fee_eur: 0,
  currency: "EUR", bucket_tag: "core", signal_event_id: null, target_price: null, stop_price: null, note: null,
})

const holding = (lots: [number | null, number][]): Holding => ({
  instrument: { id: 1, symbol: "X", name: "X" }, qty: 0, cost_eur: null, value_eur: null, unrealised_eur: null,
  bucket_tag: "core", next_tax_free_date: null, days_to_tax_free: null, notes: [],
  lots: lots.map(([trade_id, qty_open]) => ({
    trade_id, qty_open, buy_date: "2026-01-02", cost_per_unit_eur: 1, bucket_tag: "core", tax_free_date: "2027-01-03",
  })),
})

describe("averageBuyPrice", () => {
  it("weights each open lot's price by the units still held, without fees", () => {
    // 10 bought at 100, then 5 at 130, of which the first lot has 4 left after a sell.
    expect(averageBuyPrice(holding([[1, 4], [2, 5]]), [trade(1, 100), trade(2, 130)])).toBeCloseTo((400 + 650) / 9)
  })

  it("is unknown when a lot's trade can't be found", () => {
    expect(averageBuyPrice(holding([[1, 4], [null, 1]]), [trade(1, 100)])).toBeNull()
  })
})

describe("inRange", () => {
  const p = (date: string): HistoryPoint => ({ date, value_eur: 1, invested_eur: 1 })
  const points = [p("2025-01-10"), p("2026-06-10"), p("2026-11-20"), p("2026-12-03")]
  const today = new Date("2026-12-04T12:00:00Z")

  it("keeps the last month, six months or year, or everything", () => {
    expect(inRange(points, "1M", today).map((x) => x.date)).toEqual(["2026-11-20", "2026-12-03"])
    expect(inRange(points, "6M", today)).toHaveLength(3)
    expect(inRange(points, "1Y", today)).toHaveLength(3)
    expect(inRange(points, "ALL", today)).toBe(points)
  })
})

describe("tradeMarkers", () => {
  const row = (date: string): PricePoint => ({
    date, open: null, high: null, low: null, close: 10, volume: null, sma50: null, sma200: null, rsi14: null, drawdown: null,
  })
  const rows = [row("2026-01-02"), row("2026-01-05"), row("2026-01-06")]
  const c = { gain: "green", loss: "red" }

  it("puts buys below and sells above the bar, on the trading day of the trade or the one before", () => {
    const m = tradeMarkers(rows, [
      { date: "2026-01-06", side: "sell", qty: 2 },
      { date: "2026-01-03", side: "buy", qty: 10 }, // a Saturday: shown on Friday's bar
    ], c)
    expect(m.map((x) => [x.time, x.position, x.color])).toEqual([
      ["2026-01-02", "belowBar", "green"],
      ["2026-01-06", "aboveBar", "red"],
    ])
    expect(m[0]).toMatchObject({ shape: "arrowUp", text: "Bought 10" })
    expect(m[1]).toMatchObject({ shape: "arrowDown", text: "Sold 2" })
  })

  it("leaves out trades before the shown range", () => {
    expect(tradeMarkers(rows, [{ date: "2025-12-01", side: "buy", qty: 1 }], c)).toEqual([])
  })
})
