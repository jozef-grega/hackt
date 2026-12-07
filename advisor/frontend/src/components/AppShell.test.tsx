import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { describe, expect, it, vi } from "vitest"
import { AppRoutes } from "@/App"
import type { Dashboard } from "@/lib/types"
import { settingsFixture } from "@/test/fixtures"

const dashboard: Dashboard = {
  portfolio: {
    value_eur: 1000, cost_eur: 900, unrealised_eur: 100, allocation: [],
    opportunity_pct: 0, opportunity_cap_pct: 20, cap_exceeded: false,
  },
  top_ideas: [],
  sources: [],
  data_as_of: new Date().toISOString().slice(0, 10),
}

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getDashboard: vi.fn(async () => dashboard),
  listSignals: vi.fn(async () => []),
  getInstrument: vi.fn(async () => ({
    id: 3, name: "iShares Core MSCI World", symbol: "SWDA", yahoo_symbol: "SWDA.L", exchange: "LSE", currency: "USD",
    type: "etf", domicile: "IE", ucits: true, xtb_available: true, accumulating: true, ter: 0.2, theme: "world",
    tags: [], on_watchlist: false, fundamentals: {}, fundamentals_as_of: null,
  case: { headline: "A long-term holding.", what: "One fund.", for: ["Cheap to hold."], against: ["Its worst fall was −34 %."], idea_id: 7 },
    cheapness: { score: null, components: {}, price_only: true },
  })),
  getPrices: vi.fn(async () => []),
  getBacktests: vi.fn(async () => []),
  getSettings: vi.fn(async () => settingsFixture),
  listInstruments: vi.fn(async () => []),
  getBuckets: vi.fn(async () => []),
}))

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("AppShell", () => {
  it("shows the disclaimer and the data date on every screen", async () => {
    renderAt("/settings")
    expect(screen.getByText(/Not financial advice\. Data may be delayed or incomplete/)).toBeInTheDocument()
    expect((await screen.findAllByText(/Data as of/)).length).toBeGreaterThan(0)
  })

  it("marks the current section in both navigations; instrument pages belong to Explore", async () => {
    renderAt("/instrument/3")
    const navs = screen.getAllByRole("navigation", { name: "Main" })
    expect(navs).toHaveLength(2)
    for (const nav of navs) {
      expect(within(nav).getByRole("link", { name: /Explore/ })).toHaveAttribute("aria-current", "page")
      expect(within(nav).getByRole("link", { name: /Dashboard/ })).not.toHaveAttribute("aria-current")
    }
    expect(await screen.findByRole("heading", { name: "iShares Core MSCI World" })).toBeInTheDocument()
  })
})
