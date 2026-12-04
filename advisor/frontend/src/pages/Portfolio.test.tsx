import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { beforeEach, describe, expect, it, vi } from "vitest"
import Portfolio from "./Portfolio"
import * as api from "@/lib/api"
import { ApiError } from "@/lib/api"
import { isoDay } from "@/lib/format"
import type { Holding, TradeDetail } from "@/lib/types"
import { instrumentsFixture, settingsFixture } from "@/test/fixtures"

const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d) }

const holding: Holding = {
  instrument: { id: 1, symbol: "VWCE", name: "Vanguard FTSE All-World" }, qty: 15, cost_eur: 1500, value_eur: 1800,
  unrealised_eur: 300, bucket_tag: "core", next_tax_free_date: inDays(12), days_to_tax_free: 12,
  lots: [
    { trade_id: 1, buy_date: "2024-01-10", qty_open: 5, cost_per_unit_eur: 90, bucket_tag: "core", tax_free_date: "2025-01-11" },
    { trade_id: 2, buy_date: "2025-12-15", qty_open: 10, cost_per_unit_eur: 105, bucket_tag: "core", tax_free_date: inDays(12) },
  ],
}

const buy: TradeDetail = {
  id: 2, date: "2025-12-15", instrument: holding.instrument, side: "buy", qty: 10, price: 105, fees: 0, fx_fee_eur: 0, currency: "EUR",
  bucket_tag: "core", signal_event_id: null, target_price: null, stop_price: null, note: null,
}

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getPortfolio: vi.fn(async () => [holding]),
  listTrades: vi.fn(async () => [buy]),
  getTax: vi.fn(async (year: number) => ({ year, short_term_gains_eur: 120, long_term_gains_eur: 40, estimated_tax_eur: 0 })),
  getSettings: vi.fn(async () => settingsFixture),
  listInstruments: vi.fn(async () => instrumentsFixture),
  deleteTrade: vi.fn(),
}))

function renderPortfolio() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Portfolio /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("Portfolio", () => {
  beforeEach(() => { vi.mocked(api.deleteTrade).mockReset() })

  it("expands a holding into lots with tax-free countdowns", async () => {
    renderPortfolio()
    fireEvent.click(await screen.findByRole("button", { name: "Show lots of VWCE" }))
    const lots = screen.getByRole("table", { name: /Lots of VWCE/ })
    expect(within(lots).getByText("Tax-free since 11. 1. 2025")).toBeInTheDocument()
    expect(within(lots).getByText("Tax-free in 12 days")).toBeInTheDocument()
    expect(screen.getByText("Estimate — verify with a tax advisor")).toBeInTheDocument()
  })

  it("asks before deleting a trade and shows the API's refusal inline", async () => {
    vi.mocked(api.deleteTrade).mockRejectedValue(new ApiError(422, "sell of 10.0 exceeds open quantity (instrument 1)"))
    renderPortfolio()
    const trades = await screen.findByRole("list", { name: "Trades" })
    fireEvent.click(within(trades).getByRole("button", { name: /Delete trade: Buy 10 VWCE/ }))
    const dialog = await screen.findByRole("dialog")
    expect(api.deleteTrade).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete trade" }))
    await waitFor(() => expect(api.deleteTrade).toHaveBeenCalledWith(2))
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("sell of 10.0 exceeds open quantity")
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("shows a holding without an FX rate as unvalued, with the reason, and keeps it out of the totals", async () => {
    const usd: Holding = {
      instrument: { id: 9, symbol: "AAPL", name: "Apple" }, qty: 1, cost_eur: null, value_eur: null, unrealised_eur: null,
      bucket_tag: "core", next_tax_free_date: inDays(300), days_to_tax_free: 300,
      lots: [{ trade_id: 3, buy_date: "2026-11-30", qty_open: 1, cost_per_unit_eur: null, bucket_tag: "core", tax_free_date: inDays(300) }],
      notes: ["missing FX rate for USD on 2026-11-30"],
    }
    vi.mocked(api.getPortfolio).mockResolvedValueOnce([holding, usd])
    renderPortfolio()
    expect(await screen.findByText("missing FX rate for USD on 2026-11-30")).toBeInTheDocument()
    expect(screen.getByText("Some holdings have no price yet")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Show lots of AAPL" }))
    expect(await screen.findByRole("table", { name: /Lots of AAPL/ })).toBeInTheDocument()
  })
})
