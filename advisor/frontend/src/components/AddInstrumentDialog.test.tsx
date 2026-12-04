import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useParams } from "react-router"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { AddInstrumentDialog } from "./AddInstrumentDialog"
import * as api from "@/lib/api"
import { ApiError } from "@/lib/api"
import type { InstrumentDetail, SearchResult } from "@/lib/types"

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  addInstrument: vi.fn(),
  searchSymbols: vi.fn(),
}))

const result = (over: Partial<SearchResult>): SearchResult => ({
  symbol: "NVDA", name: "NVIDIA Corporation", exchange: "NASDAQ", type: "stock", listing: "us", instrument_id: null, ...over,
})

function InstrumentStub() {
  return <p>Instrument page {useParams().id}</p>
}

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/explore"]}>
        <Routes>
          <Route path="/explore" element={<AddInstrumentDialog />} />
          <Route path="/instrument/:id" element={<InstrumentStub />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole("button", { name: "Find a company or ETF" }))
}

const typeSearch = (q: string) => fireEvent.change(screen.getByLabelText("Name or ticker"), { target: { value: q } })

function submitSymbol(symbol: string) {
  fireEvent.change(screen.getByLabelText("Yahoo symbol"), { target: { value: symbol } })
  fireEvent.click(screen.getByRole("button", { name: "Add by symbol" }))
}

describe("AddInstrumentDialog", () => {
  // Braces matter: a function returned from beforeEach runs as teardown.
  beforeEach(() => {
    vi.mocked(api.addInstrument).mockReset()
    vi.mocked(api.searchSymbols).mockReset()
  })

  it("searches by name and adds the picked result, then opens it", async () => {
    vi.mocked(api.searchSymbols).mockResolvedValue([result({})])
    vi.mocked(api.addInstrument).mockResolvedValue({ id: 7 } as InstrumentDetail)
    renderDialog()
    typeSearch("nvid")
    const list = await screen.findByRole("list", { name: "Search results" })
    expect(api.searchSymbols).toHaveBeenCalledWith("nvid")
    fireEvent.click(within(list).getByRole("button", { name: /NVIDIA Corporation/ }))
    expect(await screen.findByText("Instrument page 7")).toBeInTheDocument()
    expect(api.addInstrument).toHaveBeenCalledWith("NVDA", { name: "NVIDIA Corporation" })
  })

  it("doesn't search for a single character", async () => {
    renderDialog()
    typeSearch("n")
    await new Promise((r) => setTimeout(r, 400))
    expect(api.searchSymbols).not.toHaveBeenCalled()
  })

  it("opens an instrument already in the app instead of adding it again", async () => {
    vi.mocked(api.searchSymbols).mockResolvedValue([result({ symbol: "VWCE.DE", name: "Vanguard FTSE All-World", instrument_id: 3, listing: "europe", type: "etf" })])
    renderDialog()
    typeSearch("vanguard")
    fireEvent.click(await screen.findByRole("button", { name: /Vanguard FTSE All-World.*Open/ }))
    expect(await screen.findByText("Instrument page 3")).toBeInTheDocument()
    expect(api.addInstrument).not.toHaveBeenCalled()
  })

  it("warns that a US-listed fund isn't for EU investors", async () => {
    vi.mocked(api.searchSymbols).mockResolvedValue([result({ symbol: "QQQ", name: "Invesco QQQ Trust", type: "etf" })])
    renderDialog()
    typeSearch("qqq")
    expect(await screen.findByText(/US fund: EU investors usually can't buy it/)).toBeInTheDocument()
  })

  it("says when nothing is found and when the search is down", async () => {
    vi.mocked(api.searchSymbols).mockResolvedValueOnce([])
    renderDialog()
    typeSearch("qwxz")
    expect(await screen.findByText(/Nothing found/)).toBeInTheDocument()
    vi.mocked(api.searchSymbols).mockRejectedValueOnce(new ApiError(502, "Yahoo search is unavailable right now: timed out"))
    typeSearch("qwxzy")
    expect(await screen.findByRole("alert")).toHaveTextContent("Yahoo search is unavailable right now")
  })

  it("shows a duplicate (409) inline and keeps the dialog open", async () => {
    vi.mocked(api.addInstrument).mockRejectedValue(new ApiError(409, "instrument VWCE.DE already exists"))
    renderDialog()
    submitSymbol("VWCE.DE")
    expect(await screen.findByRole("alert")).toHaveTextContent("instrument VWCE.DE already exists")
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(screen.queryByLabelText("Listing currency")).not.toBeInTheDocument()
  })

  it("asks for the currency when the server can't determine it, then opens the new instrument", async () => {
    vi.mocked(api.addInstrument)
      .mockRejectedValueOnce(new ApiError(422, "currency could not be determined; please provide it"))
      .mockResolvedValueOnce({ id: 42 } as InstrumentDetail)
    renderDialog()
    submitSymbol("XYZ")
    fireEvent.change(await screen.findByLabelText("Listing currency"), { target: { value: "usd" } })
    fireEvent.click(screen.getByRole("button", { name: "Add by symbol" }))

    expect(await screen.findByText("Instrument page 42")).toBeInTheDocument()
    await waitFor(() => expect(api.addInstrument).toHaveBeenLastCalledWith("XYZ", { currency: "USD" }))
  })

  it("asks for the currency for a picked search result too", async () => {
    vi.mocked(api.searchSymbols).mockResolvedValue([result({ symbol: "ABC.F", name: "Abc AG", listing: "europe" })])
    vi.mocked(api.addInstrument).mockRejectedValueOnce(new ApiError(422, "currency could not be determined; please provide it"))
    renderDialog()
    typeSearch("abc")
    fireEvent.click(await screen.findByRole("button", { name: /Abc AG/ }))
    expect(await screen.findByLabelText("Listing currency")).toBeInTheDocument()
    expect(screen.getByLabelText("Yahoo symbol")).toHaveValue("ABC.F")
  })
})
