import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { describe, expect, it, vi } from "vitest"
import Dashboard from "./Dashboard"
import type { Dashboard as DashboardData, Signal } from "@/lib/types"

const idea = (id: number, instrument: Signal["instrument"], reasons: string[]): Signal => ({
  id, detector: "quality_dip", label: "Quality dip", instrument, date: "2026-12-02", score: 80 - id,
  status: "new", payload: { reasons },
})

const data: DashboardData = {
  portfolio: {
    value_eur: 10_000, cost_eur: 9_000, unrealised_eur: 1_000,
    allocation: [
      { bucket_key: "world", name: "World", target_pct: 60, actual_pct: 55 },
      { bucket_key: "nasdaq100", name: "Nasdaq-100", target_pct: 25, actual_pct: 30 },
      { bucket_key: "tech", name: "Tech", target_pct: 15, actual_pct: 15 },
    ],
    opportunity_pct: 24, opportunity_cap_pct: 20, cap_exceeded: true,
  },
  top_ideas: [
    idea(1, { id: 7, symbol: "ASML", name: "ASML Holding" }, ["Down 24% from its 52-week high of 900.00."]),
    idea(2, null, ["World is 6 pp under target."]),
  ],
  sources: [{ source: "yahoo", last_success: "2026-12-01T21:30:00", last_failure: "2026-12-02T21:30:00", last_error: "timeout" }],
  data_as_of: "2026-12-02",
}

vi.mock("@/lib/api", () => ({ getDashboard: vi.fn(async () => data) }))

function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Dashboard /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("Dashboard", () => {
  it("links each idea to its instrument, or to the inbox for portfolio events, with a one-line reason", async () => {
    renderDashboard()
    const list = await screen.findByRole("list", { name: "Top ideas" })
    const links = within(list).getAllByRole("link")
    expect(links[0]).toHaveAttribute("href", "/instrument/7")
    expect(links[0]).toHaveTextContent("Down 24% from its 52-week high")
    expect(links[1]).toHaveAttribute("href", "/ideas")
  })

  it("warns when the opportunity share is over the cap", async () => {
    renderDashboard()
    expect(await screen.findByText(/Above your 20 % cap/)).toBeInTheDocument()
    expect(screen.getByRole("meter", { name: /opportunity share/i })).toHaveAttribute("aria-valuenow", "24")
  })

  it("shows allocation drift and names a failed source", async () => {
    renderDashboard()
    const table = await screen.findByRole("table")
    expect(within(table).getByRole("row", { name: /World/ })).toHaveTextContent("−5,0 pp")
    expect(screen.getByText(/Failed .*timeout/)).toBeInTheDocument()
  })
})
