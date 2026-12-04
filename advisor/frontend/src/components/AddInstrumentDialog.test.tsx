import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useParams } from "react-router"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { AddInstrumentDialog } from "./AddInstrumentDialog"
import * as api from "@/lib/api"
import { ApiError } from "@/lib/api"
import type { InstrumentDetail } from "@/lib/types"

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  addInstrument: vi.fn(),
}))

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
  fireEvent.click(screen.getByRole("button", { name: "Add instrument" }))
}

function submit(symbol: string) {
  fireEvent.change(screen.getByLabelText("Yahoo symbol"), { target: { value: symbol } })
  fireEvent.click(screen.getByRole("button", { name: "Add instrument" }))
}

describe("AddInstrumentDialog", () => {
  // Braces matter: a function returned from beforeEach runs as teardown.
  beforeEach(() => { vi.mocked(api.addInstrument).mockReset() })

  it("shows a duplicate (409) inline and keeps the dialog open", async () => {
    vi.mocked(api.addInstrument).mockRejectedValue(new ApiError(409, "instrument VWCE.DE already exists"))
    renderDialog()
    submit("VWCE.DE")
    expect(await screen.findByRole("alert")).toHaveTextContent("instrument VWCE.DE already exists")
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(screen.queryByLabelText("Listing currency")).not.toBeInTheDocument()
  })

  it("shows a 422 inline without asking for a currency when the detail doesn't ask for one", async () => {
    vi.mocked(api.addInstrument).mockRejectedValue(
      new ApiError(422, "could not validate FOO.L: currency GBp quote failed"))
    renderDialog()
    submit("FOO.L")
    expect(await screen.findByRole("alert")).toHaveTextContent("could not validate FOO.L")
    expect(screen.queryByLabelText("Listing currency")).not.toBeInTheDocument()
  })

  it("asks for the currency when the server can't determine it, then opens the new instrument", async () => {
    vi.mocked(api.addInstrument)
      .mockRejectedValueOnce(new ApiError(422, "currency could not be determined; please provide it"))
      .mockResolvedValueOnce({ id: 42 } as InstrumentDetail)
    renderDialog()
    submit("XYZ")
    fireEvent.change(await screen.findByLabelText("Listing currency"), { target: { value: "usd" } })
    fireEvent.click(screen.getByRole("button", { name: "Add instrument" }))

    expect(await screen.findByText("Instrument page 42")).toBeInTheDocument()
    await waitFor(() => expect(api.addInstrument).toHaveBeenLastCalledWith("XYZ", { currency: "USD" }))
  })
})
