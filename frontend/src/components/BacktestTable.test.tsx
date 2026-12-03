import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { BacktestTable } from "./BacktestTable"
import type { Backtest } from "@/lib/types"

const computed: Backtest = {
  detector: "quality_dip", label: "Quality dip", signals: 12, first_date: "2019-01-02", last_date: "2025-11-03",
  hit_rate: { 21: 0.6, 63: 0.6, 126: 0.5, 252: 0.7 }, avg_return: { 21: 0.01, 63: 0.02, 126: 0.03, 252: 0.05 },
  computed_at: "2026-12-01T10:00:00",
}

const missing: Backtest = {
  detector: "valuation_low", label: "Valuation low", signals: null, first_date: null, last_date: null,
  hit_rate: {}, avg_return: {}, computed_at: null,
}

describe("BacktestTable", () => {
  it("says a backtest is not computed yet instead of showing zero signals", () => {
    render(<BacktestTable backtests={[computed, missing]} />)
    const row = document.querySelector('[data-detector="valuation_low"]')!
    expect(row).toHaveTextContent("Backtest not computed yet")
    expect(row).not.toHaveTextContent("Not enough history")
    expect(document.querySelector('[data-detector="quality_dip"]')).not.toHaveTextContent("not computed")
    expect(screen.getAllByText("Backtest not computed yet")).toHaveLength(1)
  })
})
