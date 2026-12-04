import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { describe, expect, it, vi } from "vitest"
import Dashboard from "./Dashboard"
import * as api from "@/lib/api"
import { ApiError } from "@/lib/api"
import type { Action, Dashboard as DashboardData, SetupStatus, Signal } from "@/lib/types"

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

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getDashboard: vi.fn(async () => data),
  refreshData: vi.fn(async () => ({ status: "started" })),
  getActions: vi.fn(async (): Promise<Action[]> => [
    { rank: 10, tone: "urgent", kind: "sell", title: "Sell alert: NVDA reached your target", detail: "Sell 3 units of NVDA",
      link: "/ideas?event=4", signal_id: 4 },
    { rank: 40, tone: "action", kind: "deposit", title: "Have money to invest? Plan your deposit", detail: null,
      link: "/#deposit-planner", signal_id: null },
  ]),
  getSetup: vi.fn(async (): Promise<SetupStatus> => ({
    steps: [{ key: "xtb", done: false, remaining: 12 }, { key: "profile", done: true },
            { key: "notifications", done: false }, { key: "holdings", done: false }],
    complete: false, dismissed: false, risk_profile: "growth",
  })),
  saveSettings: vi.fn(async () => ({})),
}))

function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Dashboard /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("Dashboard", () => {
  it("leads with what to do now, most important first, each linking to where you act", async () => {
    renderDashboard()
    const todo = await screen.findByRole("list", { name: "To do, most important first" })
    const links = within(todo).getAllByRole("link")
    expect(links[0]).toHaveTextContent("Sell alert: NVDA reached your target")
    expect(links[0]).toHaveAttribute("href", "/ideas?event=4")
    expect(links[1]).toHaveAttribute("href", "/#deposit-planner")
  })

  it("shows the getting started steps left, and hides them on request", async () => {
    renderDashboard()
    const card = await screen.findByRole("region", { name: "Getting started" })
    expect(card).toHaveTextContent("3 of 4 steps left")
    expect(card).toHaveTextContent("12 left to check.")
    expect(within(card).getByRole("link", { name: "Check them now" })).toHaveAttribute("href", "/setup/xtb")
    expect(card).toHaveTextContent("Pick your risk profile (done)")
    fireEvent.click(within(card).getByRole("button", { name: "I don't own anything yet" }))
    await waitFor(() => expect(api.saveSettings).toHaveBeenCalledWith({ setup_holdings_done: true }))
    fireEvent.click(within(card).getByRole("button", { name: "Hide the getting started list" }))
    await waitFor(() => expect(api.saveSettings).toHaveBeenLastCalledWith({ setup_dismissed: true }))
  })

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

  it("shows a loading state instead of empty figures while the dashboard loads", () => {
    vi.mocked(api.getDashboard).mockReturnValueOnce(new Promise(() => {}))
    renderDashboard()
    expect(screen.getByText(/loading your portfolio/i)).toBeInTheDocument()
    expect(screen.queryByText("—")).not.toBeInTheDocument()
  })

  it("says the dashboard failed to load, with the reason and a retry, instead of showing dashes", async () => {
    vi.mocked(api.getDashboard).mockRejectedValueOnce(new ApiError(500, "database is locked"))
    renderDashboard()
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent(/couldn't load the dashboard/i)
    expect(alert).toHaveTextContent("database is locked")
    expect(screen.queryByText("—")).not.toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Data sources" })).not.toBeInTheDocument()

    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }))
    expect(await screen.findByRole("list", { name: "Top ideas" })).toBeInTheDocument()
  })

  it("starts a data refresh from the sources panel, and says when one is already running", async () => {
    renderDashboard()
    const panel = await screen.findByRole("region", { name: "Data sources" })
    fireEvent.click(within(panel).getByRole("button", { name: "Refresh data now" }))
    expect(await within(panel).findByText(/Refresh started/)).toBeInTheDocument()
    expect(api.refreshData).toHaveBeenCalledTimes(1)

    vi.mocked(api.refreshData).mockRejectedValueOnce(new ApiError(409, "a data refresh is already running"))
    fireEvent.click(within(panel).getByRole("button", { name: "Refresh data now" }))
    expect(await within(panel).findByRole("alert")).toHaveTextContent(/already running/)
  })

  it("lists holdings left out of the totals because an FX rate is missing", async () => {
    vi.mocked(api.getDashboard).mockResolvedValueOnce({
      ...data, portfolio: { ...data.portfolio, notes: ["AAPL: missing FX rate for USD on 2026-12-01; left out of the totals"] },
    })
    renderDashboard()
    const list = await screen.findByRole("list", { name: "Portfolio warnings" })
    expect(list).toHaveTextContent("AAPL: missing FX rate for USD on 2026-12-01")
  })
})
