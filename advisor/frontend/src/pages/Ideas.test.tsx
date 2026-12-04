import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import Ideas from "./Ideas"
import * as api from "@/lib/api"
import { isoDay } from "@/lib/format"
import type { Signal } from "@/lib/types"
import { instrumentsFixture, settingsFixture } from "@/test/fixtures"

const dip: Signal = {
  id: 11, detector: "quality_dip", label: "Quality dip", instrument: { id: 4, symbol: "MSFT", name: "Microsoft" },
  date: "2026-12-02", score: 78, status: "new",
  payload: {
    reasons: ["Down 22% from its 52-week high of 520.00.", "Revenue is still growing 15% a year."],
    metrics: { price: 405.6, annual_volatility: 0.27, max_drawdown: 37.1, drawdown_pct: 22 },
    exit_target: 520, stop: 344.76, price_only: false, after_tax_eur: 228.4,
    backtest: { signals: 40, hit_rate: { 21: 0.55, 63: 0.625, 126: 0.6, 252: null }, avg_return: {}, first_date: "2019-03-01", last_date: "2026-10-01" },
    analyst_note: "Cloud growth intact; watch capex guidance.",
  },
}

const breakout: Signal = {
  id: 12, detector: "trend_breakout", label: "Trend breakout", instrument: { id: 3, symbol: "ASML", name: "ASML Holding" },
  date: "2026-12-01", score: 64, status: "seen", payload: { reasons: ["Closed at a new 52-week high."], price_only: true },
}

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  listSignals: vi.fn(async () => [breakout, dip]),
  listInstruments: vi.fn(async () => instrumentsFixture),
  getSettings: vi.fn(async () => settingsFixture),
  getDashboard: vi.fn(async () => ({ sources: [], data_as_of: "2026-12-02" })),
  updateSignal: vi.fn(async (id: number, status: string) => ({ ...dip, id, status })),
  addTrade: vi.fn(),
}))

function renderIdeas(url = "/ideas") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}><Ideas /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("Ideas, to review", () => {
  it("shows the 5 strongest first, and the rest on request", async () => {
    const many = Array.from({ length: 7 }, (_, i): Signal => ({
      ...breakout, id: 100 + i, score: 90 - i, status: "new",
      instrument: { id: 3, symbol: `S${i}`, name: `Stock ${i}` },
    }))
    vi.mocked(api.listSignals).mockResolvedValueOnce(many)
    renderIdeas()
    const list = await screen.findByRole("list", { name: "To review" })
    expect(within(list).getAllByRole("article")).toHaveLength(5)
    expect(screen.getByText("Showing the 5 strongest of 7 ideas to review.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Show all 7" }))
    expect(within(list).getAllByRole("article")).toHaveLength(7)
  })

  it("shows the order an idea suggests, with a line to copy", async () => {
    vi.mocked(api.listSignals).mockResolvedValueOnce([{ ...dip, order: {
      side: "buy", symbol: "MSFT", amount_eur: 400, units: 1.15, price: 405.6, currency: "USD",
      stop: 344.76, stop_pct: -15, target: 520, target_pct: 28.2,
      text: "Buy 400 € of MSFT (about 1,15 units at 405,60 USD), stop loss 344,76 (-15,0 %)", note: null,
    } }])
    renderIdeas()
    const ticket = await screen.findByRole("region", { name: "Your order on XTB" })
    expect(ticket).toHaveTextContent(/Buy 400,00\s€ of MSFT/)
    expect(ticket).toHaveTextContent("About 1,15 units at 405,60 USD")
    expect(within(ticket).getByRole("button", { name: /^Copy "Buy 400 € of MSFT/ })).toBeInTheDocument()
    expect(ticket).toHaveTextContent("How to place it on XTB")
  })
})

describe("Ideas", () => {
  beforeEach(() => {
    vi.mocked(api.addTrade).mockReset()
    vi.mocked(api.updateSignal).mockClear()
  })

  it("shows reasons, levels, the hypothetical after-tax figure, backtest hit rate and analyst note", async () => {
    renderIdeas()
    const card = await screen.findByRole("article", { name: /MSFT/ })
    expect(within(card).getByRole("list", { name: "Reasons" })).toHaveTextContent("Revenue is still growing")
    expect(within(card).getByRole("button", { name: "Hypothetical position — after estimated tax if sold at target" })).toBeInTheDocument()
    expect(within(card).getByText(/\+228,40\s€/)).toBeInTheDocument()
    expect(within(card).getByText("63 %")).toBeInTheDocument()
    expect(within(card).getByText(/Cloud growth intact/)).toBeInTheDocument()
    expect(within(card).getByText("Volatility, a year")).toBeInTheDocument()
    // New ideas come first, and the price-only idea is tagged.
    const cards = screen.getAllByRole("article")
    expect(cards[0]).toHaveAccessibleName(/MSFT/)
    expect(within(cards[1]).getByText("price-only")).toBeInTheDocument()
    expect(screen.getAllByText(/Not financial advice/).length).toBeGreaterThan(0)
  })

  it("\"I bought this\" prefills the trade from the idea and marks the idea acted on once saved", async () => {
    vi.mocked(api.addTrade).mockResolvedValue({
      id: 70, date: isoDay(), instrument_id: 4, side: "buy", qty: 2, price: 405.6, fees: 0, currency: "USD", bucket_tag: "opportunity",
    })
    renderIdeas()
    const card = await screen.findByRole("article", { name: /MSFT/ })
    fireEvent.click(within(card).getByRole("button", { name: "I bought this" }))

    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByLabelText("Instrument")).toHaveValue("4")
    expect(within(dialog).getByRole("radio", { name: "Opportunity" })).toBeChecked()
    expect(within(dialog).getByRole("radio", { name: "Buy" })).toBeChecked()
    expect(within(dialog).getByLabelText(/^Target price \(USD\)/)).toHaveValue("520")
    expect(within(dialog).getByLabelText(/^Stop price \(USD\)/)).toHaveValue("344,76")
    expect(within(dialog).getByLabelText("Date")).toHaveValue(isoDay())

    fireEvent.change(within(dialog).getByLabelText("Quantity"), { target: { value: "2" } })
    fireEvent.change(within(dialog).getByLabelText(/^Price per unit/), { target: { value: "405,60" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))

    await waitFor(() => expect(api.updateSignal).toHaveBeenCalledWith(11, "acted"))
    expect(api.addTrade).toHaveBeenCalledWith({
      date: isoDay(), instrument_id: 4, side: "buy", qty: 2, price: 405.6, fees: 0, fx_fee_eur: 0, currency: "USD",
      bucket_tag: "opportunity", signal_event_id: 11, target_price: 520, stop_price: 344.76, note: null,
    })
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  })

  it("does not mark the idea acted on when the trade is refused", async () => {
    vi.mocked(api.addTrade).mockRejectedValue(new api.ApiError(422, "trade currency EUR does not match MSFT's listing currency USD"))
    renderIdeas()
    fireEvent.click(within(await screen.findByRole("article", { name: /MSFT/ })).getByRole("button", { name: "I bought this" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText("Quantity"), { target: { value: "1" } })
    fireEvent.change(within(dialog).getByLabelText(/^Price per unit/), { target: { value: "400" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("does not match")
    expect(api.updateSignal).not.toHaveBeenCalled()
  })

  it("marks an idea seen or dismisses it", async () => {
    renderIdeas()
    const card = await screen.findByRole("article", { name: /MSFT/ })
    fireEvent.click(within(card).getByRole("button", { name: "Mark seen" }))
    await waitFor(() => expect(api.updateSignal).toHaveBeenCalledWith(11, "seen"))
    fireEvent.click(within(screen.getByRole("article", { name: /ASML/ })).getByRole("button", { name: "Dismiss" }))
    await waitFor(() => expect(api.updateSignal).toHaveBeenCalledWith(12, "dismissed"))
  })

  it("says the trade was saved when marking the idea fails, offers a retry, and stops offering the buy", async () => {
    vi.mocked(api.addTrade).mockResolvedValue({
      id: 71, date: isoDay(), instrument_id: 4, side: "buy", qty: 1, price: 400, fees: 0, currency: "USD", bucket_tag: "opportunity",
    })
    vi.mocked(api.updateSignal).mockRejectedValueOnce(new api.ApiError(500, "database is locked"))
    renderIdeas()
    const card = await screen.findByRole("article", { name: /MSFT/ })
    fireEvent.click(within(card).getByRole("button", { name: "I bought this" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText("Quantity"), { target: { value: "1" } })
    fireEvent.change(within(dialog).getByLabelText(/^Price per unit/), { target: { value: "400" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("Trade saved, but the idea couldn't be marked as acted on: database is locked")
    expect(within(card).queryByRole("button", { name: "I bought this" })).not.toBeInTheDocument()
    expect(within(card).getByText("Trade recorded")).toBeInTheDocument()
    expect(api.addTrade).toHaveBeenCalledTimes(1)

    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(api.updateSignal).toHaveBeenCalledTimes(2))
    expect(vi.mocked(api.updateSignal).mock.calls[1]).toEqual([11, "acted"])
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
  })

  it("shows that data freshness is unknown when it can't be loaded", async () => {
    vi.mocked(api.getDashboard).mockRejectedValueOnce(new api.ApiError(502, "Bad gateway"))
    renderIdeas()
    const status = await screen.findByRole("status", { name: "Data freshness" })
    expect(status).toHaveAttribute("data-state", "failed")
    expect(status).toHaveTextContent("Data date unknown")
  })

  it("opens a notification deep link: switches to the idea's view, scrolls to it and highlights it", async () => {
    const dismissed: Signal = { ...breakout, id: 13, status: "dismissed" }
    vi.mocked(api.listSignals).mockResolvedValueOnce([breakout, dip, dismissed])
    const scroll = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    onTestFinished(() => { Element.prototype.scrollIntoView = original })
    renderIdeas("/ideas?event=13")
    const item = await waitFor(() => {
      const el = document.getElementById("signal-13")
      expect(el).not.toBeNull()
      return el!
    })
    expect(screen.getByRole("button", { name: /Dismissed/ })).toHaveAttribute("aria-pressed", "true")
    expect(item).toHaveAttribute("data-highlighted", "true")
    expect(document.getElementById("signal-12")).toBeNull()  // other views stay hidden
    await waitFor(() => expect(scroll).toHaveBeenCalled())
    expect(scroll.mock.contexts[0]).toBe(item)

    fireEvent.click(screen.getByRole("button", { name: /To review/ }))  // the user can still switch
    expect(await screen.findByRole("article", { name: /MSFT/ })).toBeInTheDocument()
  })
})
