import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { PriceChart } from "./PriceChart"
import * as api from "@/lib/api"
import type { PricePoint } from "@/lib/types"

// Canvas charts don't run in jsdom; a stand-in records what the component draws.
const chart = vi.hoisted(() => {
  const series = () => ({ setData: vi.fn(), applyOptions: vi.fn(), createPriceLine: vi.fn() })
  return {
    series,
    create: vi.fn(() => ({
      addSeries: vi.fn(() => series()),
      applyOptions: vi.fn(),
      remove: vi.fn(),
      timeScale: () => ({ fitContent: vi.fn() }),
      priceScale: () => ({ applyOptions: vi.fn() }),
      panes: () => [{ setStretchFactor: vi.fn() }, { setStretchFactor: vi.fn() }],
    })),
  }
})

vi.mock("lightweight-charts", () => ({
  createChart: chart.create,
  CandlestickSeries: { type: "Candlestick" },
  AreaSeries: { type: "Area" },
  LineSeries: { type: "Line" },
  HistogramSeries: { type: "Histogram" },
  LineStyle: { Dashed: 2 },
  ColorType: { Solid: "solid" },
}))

const row = (date: string, close: number): PricePoint => ({
  date, open: close - 1, high: close + 1, low: close - 2, close, volume: 1000,
  sma50: null, sma200: null, rsi14: null, drawdown: 0,
})

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getPrices: vi.fn(async () => [row("2026-12-01", 100), row("2026-12-02", 102)]),
}))

function renderChart() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <PriceChart instrumentId={7} currency="EUR" />
    </QueryClientProvider>,
  )
}

describe("PriceChart", () => {
  it("loads one year by default and fetches five years when that range is picked", async () => {
    renderChart()
    await waitFor(() => expect(api.getPrices).toHaveBeenCalledWith(7, "1Y"))
    expect(screen.getByRole("button", { name: "1Y" })).toHaveAttribute("aria-pressed", "true")

    fireEvent.click(screen.getByRole("button", { name: "5Y" }))

    await waitFor(() => expect(api.getPrices).toHaveBeenCalledWith(7, "5Y"))
    expect(screen.getByRole("button", { name: "5Y" })).toHaveAttribute("aria-pressed", "true")
  })

  it("draws a line when open/high/low are missing, leaves out undefined averages, and disposes the chart", async () => {
    vi.mocked(api.getPrices).mockResolvedValue([
      { ...row("2026-12-01", 100), open: null, high: null, low: null, sma50: null },
      { ...row("2026-12-02", 102), open: null, high: null, low: null, sma50: 101 },
      { ...row("2026-12-03", 99), open: null, high: null, low: null, sma50: 101 },
    ])
    chart.create.mockClear()
    const view = renderChart()
    await waitFor(() => expect(chart.create).toHaveBeenCalled())

    const instance = chart.create.mock.results.at(-1)?.value
    const calls = instance.addSeries.mock.calls
    expect(calls[0][0]).toEqual({ type: "Area" })
    const sma50 = instance.addSeries.mock.results[1].value
    expect(sma50.setData).toHaveBeenCalledWith([{ time: "2026-12-02", value: 101 }, { time: "2026-12-03", value: 101 }])
    // Without an open, volume is coloured by the change from the previous close; the first bar is neutral.
    const volume = instance.addSeries.mock.results[3].value
    const colours = volume.setData.mock.calls[0][0].map((b: { color: string }) => b.color)
    expect(colours).toEqual(["rgba(141, 152, 173, 0.3)", "rgba(111, 199, 163, 0.3)", "rgba(239, 131, 125, 0.3)"])

    view.unmount()
    expect(instance.remove).toHaveBeenCalled()
  })
})
