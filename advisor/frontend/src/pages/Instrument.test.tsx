import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { beforeEach, describe, expect, it, vi } from "vitest"
import Instrument from "./Instrument"
import * as api from "@/lib/api"
import { ApiError } from "@/lib/api"
import type { Backtest, InstrumentDetail, Signal } from "@/lib/types"

const inst: InstrumentDetail = {
  id: 5, symbol: "QQQ", yahoo_symbol: "QQQ", name: "Invesco QQQ Trust", exchange: "NASDAQ", currency: "USD",
  type: "etf", domicile: "US", ucits: false, xtb_available: false, accumulating: false, ter: 0.2, theme: "nasdaq100",
  tags: [], on_watchlist: false, fundamentals: {}, fundamentals_as_of: null,
  case: { headline: "A long-term holding.", what: "One fund.", for: ["Cheap to hold."], against: ["Its worst fall was −34 %."], idea_id: 7 },
  cheapness: { score: 62, components: { trend: 70, drawdown: 54 }, price_only: true },
  last_price_date: "2026-12-02", stale: false,
}

const signal: Signal = {
  id: 1, detector: "quality_dip", label: "Quality dip", instrument: { id: 5, symbol: "QQQ", name: "Invesco QQQ Trust" },
  date: "2026-11-20", score: 71, status: "seen", payload: { reasons: ["Down 21% from its high."], price_only: true },
}

const backtest = (detector: string, label: string, signals: number, v: number | null): Backtest => ({
  detector, label, signals, first_date: signals ? "2019-01-02" : null, last_date: signals ? "2025-11-03" : null,
  hit_rate: { 21: v, 63: v, 126: v, 252: null }, avg_return: { 21: v && 0.02, 63: v && 0.04, 126: v && -0.01, 252: null },
  computed_at: "2026-12-01T10:00:00",
})

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getInstrument: vi.fn(async () => inst),
  getPrices: vi.fn(async () => []),
  getDashboard: vi.fn(async () => ({ sources: [], data_as_of: null })),
  listSignals: vi.fn(async () => [signal]),
  getBacktests: vi.fn(async () => [backtest("quality_dip", "Quality dip", 40, 0.6), backtest("valuation_low", "Valuation low", 0, null)]),
  updateInstrument: vi.fn(),
}))

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/instrument/5"]}>
        <Routes><Route path="/instrument/:id" element={<Instrument />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("Instrument", () => {
  // Braces matter: a function returned from beforeEach runs as teardown.
  beforeEach(() => { vi.mocked(api.updateInstrument).mockReset() })

  it("asks for confirmation before marking it available on XTB, and shows the API's refusal inline", async () => {
    vi.mocked(api.updateInstrument).mockRejectedValue(
      new ApiError(422, "a non-UCITS ETF cannot be marked available at XTB; verify and set ucits first, or leave it unavailable"))
    renderPage()
    fireEvent.click(await screen.findByRole("switch", { name: /Available on my XTB account/ }))

    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent("Confirm you checked this instrument is available on your XTB account")
    expect(api.updateInstrument).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, I checked it" }))

    await waitFor(() => expect(api.updateInstrument).toHaveBeenCalledWith(5, { xtb_available: true }))
    expect(await screen.findByRole("alert")).toHaveTextContent("a non-UCITS ETF cannot be marked available at XTB")
  })

  it("explains under the name why to consider it, and what to keep in mind", async () => {
    renderPage()
    const why = await screen.findByRole("region", { name: "Why consider it" })
    expect(why).toHaveTextContent("A long-term holding.")
    expect(within(why).getByRole("list", { name: "In its favour" })).toHaveTextContent("Cheap to hold.")
    expect(within(why).getByRole("list", { name: "Keep in mind" })).toHaveTextContent("Its worst fall was −34 %.")
    expect(within(why).getByRole("link", { name: "Open the idea" })).toHaveAttribute("href", "/ideas?event=7")
  })

  it("does not ask when switching availability off", async () => {
    vi.mocked(api.getInstrument).mockResolvedValueOnce({ ...inst, ucits: true, xtb_available: true })
    vi.mocked(api.updateInstrument).mockResolvedValue({ ...inst, ucits: true })
    renderPage()
    fireEvent.click(await screen.findByRole("switch", { name: /Available on my XTB account/ }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await waitFor(() => expect(api.updateInstrument).toHaveBeenCalledWith(5, { xtb_available: false }))
  })

  it("asks the server for this instrument's own history and explains why an unavailable one isn't suggested", async () => {
    renderPage()
    const history = await screen.findByRole("list", { name: "Signals for this instrument" })
    expect(api.listSignals).toHaveBeenCalledWith({ instrument_id: 5 })
    expect(within(history).getByText("Quality dip")).toBeInTheDocument()
    expect(screen.getByText("This instrument isn't marked available on XTB, so its signals aren't suggested as ideas."))
      .toBeInTheDocument()
  })

  it("leaves out the availability note when the instrument is available", async () => {
    vi.mocked(api.getInstrument).mockResolvedValueOnce({ ...inst, ucits: true, xtb_available: true })
    renderPage()
    await screen.findByRole("list", { name: "Signals for this instrument" })
    expect(screen.queryByText(/isn't marked available on XTB/)).not.toBeInTheDocument()
  })

  it("labels price-only cheapness and signals, lists this instrument's signals, and shows backtest stats", async () => {
    renderPage()
    const cheapness = await screen.findByRole("region", { name: "Cheapness" })
    expect(within(cheapness).getByText("price-only")).toBeInTheDocument()
    expect(within(cheapness).getByText("62")).toBeInTheDocument()

    const history = await screen.findByRole("list", { name: "Signals for this instrument" })
    expect(within(history).getAllByRole("listitem")).toHaveLength(1)
    expect(within(history).getByText("price-only")).toBeInTheDocument()

    const dip = (await screen.findByRole("rowheader", { name: /Quality dip/ })).closest("tr") as HTMLElement
    expect(dip).toHaveTextContent("40")
    expect(dip).toHaveTextContent(/60\s%/)
    expect(dip).toHaveTextContent("Not enough history") // the 12-month horizon
    const valuation = screen.getByRole("rowheader", { name: /Valuation low/ }).closest("tr") as HTMLElement
    expect(valuation).toHaveTextContent("Not enough history")
    expect(screen.getAllByText(/Not financial advice/).length).toBeGreaterThan(0)
  })

  it("shows the span of the stored P/E history in the cheapness breakdown", async () => {
    vi.mocked(api.getInstrument).mockResolvedValueOnce({
      ...inst, type: "stock",
      cheapness: { score: 70, components: { trend: 60, drawdown: 50, pe: 100 }, price_only: false,
                   pe_history: { from: "2023-01-02", to: "2026-12-01", points: 12 } },
    })
    renderPage()
    const list = await screen.findByRole("list", { name: "Cheapness components" })
    expect(list).toHaveTextContent("P/E history 2. 1. 2023 – 1. 12. 2026, 12 snapshots")
    expect(list).not.toHaveTextContent("No usable P/E history")
  })
})
