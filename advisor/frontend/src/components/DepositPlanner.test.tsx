import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DepositPlanner } from "./DepositPlanner"
import * as api from "@/lib/api"
import { ApiError } from "@/lib/api"
import { formatEur } from "@/lib/format"
import type { DepositPlan, InstrumentDetail } from "@/lib/types"

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>()
  return { ...actual, planDeposit: vi.fn(), getInstrument: vi.fn() }
})

const plan: DepositPlan = {
  lines: [
    { bucket_key: "world", instrument_id: 1, symbol: "VWCE", amount_eur: 600, reason: "World is 2.0 pp under target; preferred VWCE" },
    { bucket_key: "nasdaq100", instrument_id: 2, symbol: "CNDX", amount_eur: 250, reason: "Nasdaq-100 is 1.0 pp under target; preferred CNDX" },
    { bucket_key: "tech", instrument_id: 3, symbol: "IUIT", amount_eur: 150, reason: "Tech is at or above target; split by target weight; preferred IUIT" },
  ],
  as_of: "2026-12-02",
  notes: [],
}

const detail = (id: number, symbol: string, exchange: string, currency: string) =>
  ({ id, symbol, exchange, currency, name: symbol }) as InstrumentDetail

/** toHaveTextContent collapses whitespace, including the no-break spaces in sk-SK amounts. */
const plain = (s: string) => s.replace(/\s+/g, " ")

function renderPlanner() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><DepositPlanner /></MemoryRouter>
    </QueryClientProvider>,
  )
}

function submit(amount: string) {
  fireEvent.change(screen.getByLabelText(/amount to invest/i), { target: { value: amount } })
  fireEvent.click(screen.getByRole("button", { name: /plan deposit/i }))
}

beforeEach(() => {
  vi.mocked(api.planDeposit).mockResolvedValue(plan)
  vi.mocked(api.getInstrument).mockImplementation(async (id: number) =>
    ({ 1: detail(1, "VWCE", "XETRA", "EUR"), 2: detail(2, "CNDX", "LSE", "USD"), 3: detail(3, "IUIT", "LSE", "USD") })[id]!)
})

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")

afterEach(() => {
  vi.clearAllMocks()
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard)
  else Reflect.deleteProperty(navigator, "clipboard")
})

describe("DepositPlanner", () => {
  it("explains the first deposit before any plan is made", () => {
    renderPlanner()
    expect(screen.getByText(/first deposit/i)).toBeInTheDocument()
  })

  it("plans 1000 into three buy lines that sum to the deposit", async () => {
    renderPlanner()
    submit("1000")

    const list = await screen.findByRole("list", { name: /buy orders/i })
    const lines = within(list).getAllByRole("listitem")
    expect(lines).toHaveLength(3)
    expect(api.planDeposit).toHaveBeenCalledWith(1000)
    expect(lines[0]).toHaveTextContent(plain(`Buy ${formatEur(600)} of VWCE`))
    expect(lines[0]).toHaveTextContent(/preferred VWCE/)
    // Each line opens the same details page as Explore, with the listing shown.
    const link = await within(lines[0]).findByRole("link", { name: /VWCE · XETRA, EUR/ })
    expect(link).toHaveAttribute("href", "/instrument/1")
    expect(within(lines[1]).getByRole("link")).toHaveAttribute("href", "/instrument/2")
    expect(screen.getByLabelText("Total")).toHaveTextContent("1 000,00 €")
  })

  it("accepts a comma as the decimal separator", async () => {
    renderPlanner()
    submit("250,50")
    await waitFor(() => expect(api.planDeposit).toHaveBeenCalledWith(250.5))
  })

  it("reads a Slovak thousands separator as thousands, not as a decimal point", async () => {
    renderPlanner()
    submit("1.000")
    await waitFor(() => expect(api.planDeposit).toHaveBeenCalledWith(1000))
  })

  it("rejects an ambiguous amount inline without calling the server", () => {
    renderPlanner()
    submit("1.000.5")
    expect(screen.getByRole("alert")).toHaveTextContent(/such as 1 000 or 250,50/)
    expect(screen.getByLabelText(/amount to invest/i)).toHaveAttribute("aria-invalid", "true")
    expect(api.planDeposit).not.toHaveBeenCalled()
  })

  it("rejects a non-positive amount without calling the server", () => {
    renderPlanner()
    submit("0")
    expect(screen.getByRole("alert")).toHaveTextContent(/more than 0/i)
    expect(api.planDeposit).not.toHaveBeenCalled()
  })

  it("shows the server's validation message inline", async () => {
    vi.mocked(api.planDeposit).mockRejectedValue(new ApiError(422, [{ msg: "Input should be greater than 0" }]))
    renderPlanner()
    submit("5")
    expect(await screen.findByRole("alert")).toHaveTextContent("Input should be greater than 0")
  })

  it("shows notes for buckets that got nothing", async () => {
    vi.mocked(api.planDeposit).mockResolvedValue({
      ...plan, lines: [plan.lines[0]], notes: ["Tech: nothing allocated this time (already at or above target)"],
    })
    renderPlanner()
    submit("600")
    expect(await screen.findByText(/Tech: nothing allocated this time/)).toBeInTheDocument()
  })

  it("copies a buy line as plain text, and says so when the clipboard is blocked", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"))
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    renderPlanner()
    submit("1000")
    const list = await screen.findByRole("list", { name: /buy orders/i })
    const copy = within(list).getAllByRole("button", { name: /copy/i })[0]

    fireEvent.click(copy)
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`Buy ${formatEur(600)} of VWCE`))
    expect(await within(list).findByText("Copied")).toBeInTheDocument()

    fireEvent.click(copy)
    expect(await within(list).findByText(/couldn't copy/i)).toBeInTheDocument()
  })
})
