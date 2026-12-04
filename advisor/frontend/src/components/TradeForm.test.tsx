import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { TradeForm } from "./TradeForm"
import * as api from "@/lib/api"
import { ApiError } from "@/lib/api"
import { isoDay } from "@/lib/format"
import { instrumentRow, instrumentsFixture } from "@/test/fixtures"

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  listInstruments: vi.fn(async () => [
    ...instrumentsFixture, instrumentRow(8, "VUSA.L", "Vanguard S&P 500 (London)", { currency: "GBp" }),
  ]),
  addTrade: vi.fn(),
}))

function renderForm(props: Partial<Parameters<typeof TradeForm>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const onSaved = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <TradeForm open onOpenChange={() => {}} onSaved={onSaved} {...props} />
    </QueryClientProvider>,
  )
  return { onSaved }
}

const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe("TradeForm", () => {
  beforeEach(() => { vi.mocked(api.addTrade).mockReset() })

  it("shows the API's oversell refusal inline and keeps the form open", async () => {
    vi.mocked(api.addTrade).mockRejectedValue(new ApiError(422, "sell of 10.0 exceeds open quantity (instrument 4)"))
    const { onSaved } = renderForm({ initial: { instrument_id: 4, side: "sell" } })
    const dialog = await screen.findByRole("dialog")
    await within(dialog).findByText(/Prices in USD/)
    type(/^Quantity/, "10")
    type(/^Price per unit/, "410,50")
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("sell of 10.0 exceeds open quantity")
    expect(api.addTrade).toHaveBeenCalledWith(expect.objectContaining({
      instrument_id: 4, side: "sell", qty: 10, price: 410.5, currency: "USD", date: isoDay(),
    }))
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("asks for XTB's conversion fee in EUR only for an instrument not quoted in EUR", async () => {
    vi.mocked(api.addTrade).mockResolvedValue({
      id: 10, date: isoDay(), instrument_id: 4, side: "buy", qty: 2, price: 400, fees: 0, currency: "USD", bucket_tag: "core",
    })
    const { onSaved } = renderForm({ initial: { instrument_id: 4 } })
    const dialog = await screen.findByRole("dialog")
    await within(dialog).findByText(/Prices in USD/)
    type(/^Quantity/, "2")
    type(/^Price per unit/, "400")
    type("Currency conversion fee (EUR)", "abc")
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))
    expect(await within(dialog).findByText(/Enter the conversion fee in euros/)).toBeInTheDocument()
    type("Currency conversion fee (EUR)", "3,70")
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api.addTrade).toHaveBeenCalledWith(expect.objectContaining({ fx_fee_eur: 3.7, fees: 0, currency: "USD" }))
  })

  it("has no conversion fee for an instrument quoted in EUR", async () => {
    renderForm({ initial: { instrument_id: 1 } })
    const dialog = await screen.findByRole("dialog")
    await within(dialog).findByText(/Prices in EUR/)
    expect(within(dialog).queryByLabelText("Currency conversion fee (EUR)")).not.toBeInTheDocument()
  })

  it("reads Slovak-style numbers and refuses unreadable ones before calling the server", async () => {
    vi.mocked(api.addTrade).mockResolvedValue({
      id: 9, date: isoDay(), instrument_id: 1, side: "buy", qty: 1.5, price: 1000.5, fees: 1, currency: "EUR", bucket_tag: "core",
    })
    const { onSaved } = renderForm({ initial: { instrument_id: 1 } })
    const dialog = await screen.findByRole("dialog")
    await within(dialog).findByText(/Prices in EUR/)
    type(/^Quantity/, "1,5")
    type(/^Price per unit/, "1.000.5")
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))
    expect(await within(dialog).findByText(/Enter a price, such as/)).toBeInTheDocument()
    expect(api.addTrade).not.toHaveBeenCalled()

    type(/^Price per unit/, "1.000,50")
    type(/^Fees/, "1")
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api.addTrade).toHaveBeenCalledWith(expect.objectContaining({ qty: 1.5, price: 1000.5, fees: 1, bucket_tag: "core" }))
  })

  it("refuses a three-decimal quantity that could mean thousands", async () => {
    renderForm({ initial: { instrument_id: 1 } })
    const dialog = await screen.findByRole("dialog")
    await within(dialog).findByText(/Prices in EUR/)
    type(/^Quantity/, "1,125")
    type(/^Price per unit/, "100")
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))
    expect(await within(dialog).findByText("Ambiguous — write 1125 or 1,1250")).toBeInTheDocument()
    expect(screen.getByLabelText(/^Quantity/)).toHaveAttribute("aria-invalid", "true")
    expect(api.addTrade).not.toHaveBeenCalled()

    type(/^Quantity/, "1,1250")
    vi.mocked(api.addTrade).mockResolvedValue({
      id: 3, date: isoDay(), instrument_id: 1, side: "buy", qty: 1.125, price: 100, fees: 0, currency: "EUR", bucket_tag: "core",
    })
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))
    await waitFor(() => expect(api.addTrade).toHaveBeenCalledWith(expect.objectContaining({ qty: 1.125 })))
  })

  it("asks for pence prices but pound fees on a GBp listing", async () => {
    renderForm({ initial: { instrument_id: 8 } })
    const dialog = await screen.findByRole("dialog")
    expect(await within(dialog).findByLabelText("Price per unit (GBp, pence)")).toBeInTheDocument()
    expect(within(dialog).getByLabelText("Fees (GBP, pounds)")).toBeInTheDocument()
  })

  it("refuses a date in the future", async () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    renderForm({ initial: { instrument_id: 1 } })
    const dialog = await screen.findByRole("dialog")
    await within(dialog).findByText(/Prices in EUR/)
    type("Date", isoDay(tomorrow))
    type(/^Quantity/, "1")
    type(/^Price per unit/, "100")
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trade" }))
    expect(await within(dialog).findByText("Enter the trade date, today or earlier.")).toBeInTheDocument()
    expect(api.addTrade).not.toHaveBeenCalled()
  })
})
