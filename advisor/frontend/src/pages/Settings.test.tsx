import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { beforeEach, describe, expect, it, vi } from "vitest"
import Settings from "./Settings"
import * as api from "@/lib/api"
import { ApiError } from "@/lib/api"
import { bucketsFixture, instrumentsFixture, settingsFixture } from "@/test/fixtures"

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getSettings: vi.fn(async () => settingsFixture),
  getBuckets: vi.fn(async () => bucketsFixture),
  listInstruments: vi.fn(async () => instrumentsFixture),
  saveSettings: vi.fn(),
  saveBuckets: vi.fn(),
  testNotify: vi.fn(),
  setRiskProfile: vi.fn(),
}))

function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Settings /></MemoryRouter>
    </QueryClientProvider>,
  )
}

describe("Settings", () => {
  beforeEach(() => {
    vi.mocked(api.saveSettings).mockReset()
    vi.mocked(api.saveBuckets).mockReset()
    vi.mocked(api.testNotify).mockReset()
  })

  it("blocks saving bucket targets that don't total 100 and shows the running sum", async () => {
    renderSettings()
    const section = await screen.findByRole("region", { name: "Target allocation" })
    const world = await within(section).findByLabelText("World target")
    expect(within(section).getByText(/Total 100 %/)).toBeInTheDocument()

    fireEvent.change(world, { target: { value: "50" } })
    expect(within(section).getByText(/Total 90 %/)).toBeInTheDocument()
    expect(within(section).getByRole("alert")).toHaveTextContent("Targets must add up to 100 %. Add 10 % somewhere.")
    fireEvent.click(within(section).getByRole("button", { name: "Save allocation" }))
    expect(api.saveBuckets).not.toHaveBeenCalled()

    fireEvent.change(within(section).getByLabelText("Tech target"), { target: { value: "25" } })
    expect(within(section).getByText(/Total 100 %/)).toBeInTheDocument()
    vi.mocked(api.saveBuckets).mockImplementation(async (b) => b)
    fireEvent.click(within(section).getByRole("button", { name: "Save allocation" }))
    await waitFor(() => expect(api.saveBuckets).toHaveBeenCalledWith([
      { ...bucketsFixture[0], target_pct: 50 },
      bucketsFixture[1],
      { ...bucketsFixture[2], target_pct: 25 },
    ]))
  })

  it("sends only the changed keys", async () => {
    vi.mocked(api.saveSettings).mockImplementation(async (c) => ({ ...settingsFixture, ...c }))
    renderSettings()
    fireEvent.change(await screen.findByLabelText("Minimum score"), { target: { value: "70" } })
    fireEvent.click(screen.getByRole("switch", { name: "Weekly digest" }))
    // Typing the current value again is not a change.
    fireEvent.change(screen.getByLabelText(/^Income tax up to the threshold/), { target: { value: "19" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(api.saveSettings).toHaveBeenCalledTimes(1))
    expect(vi.mocked(api.saveSettings).mock.calls[0][0]).toEqual({ notify_min_score: 70, notify_weekly_digest: true })
  })

  it("shows a per-key validation error next to its field", async () => {
    vi.mocked(api.saveSettings).mockRejectedValue(new ApiError(422, "notify_min_score must be between 0 and 100"))
    renderSettings()
    const field = await screen.findByLabelText("Minimum score")
    fireEvent.change(field, { target: { value: "170" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"))
    expect(field).toHaveAccessibleDescription(/must be between 0 and 100/)
  })

  it("switches risk profile after confirming, then reloads the buckets", async () => {
    vi.mocked(api.setRiskProfile).mockResolvedValue({ ...settingsFixture, risk_profile: "growth", opportunity_cap_pct: 30 })
    const growth = [40, 35, 25].map((t, i) => ({ ...bucketsFixture[i], target_pct: t }))
    renderSettings()
    await screen.findByRole("region", { name: "Target allocation" })
    const calls = vi.mocked(api.getBuckets).mock.calls.length
    // An unreadable field before the switch must not keep blocking saves afterwards.
    fireEvent.change(screen.getByLabelText("Opportunity cap"), { target: { value: "abc" } })
    vi.mocked(api.getBuckets).mockResolvedValue(growth)
    fireEvent.click(screen.getByRole("radio", { name: /Growth/ }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent("Your bucket targets become 40 / 35 / 25 %")
    expect(api.setRiskProfile).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Switch to Growth" }))
    await waitFor(() => expect(api.setRiskProfile).toHaveBeenCalledWith("growth"))
    await waitFor(() => expect(vi.mocked(api.getBuckets).mock.calls.length).toBeGreaterThan(calls))
    expect(await screen.findByRole("radio", { name: /Growth/ })).toHaveAttribute("aria-checked", "true")
    const section = screen.getByRole("region", { name: "Target allocation" })
    await waitFor(() => expect(within(section).getByLabelText("World target")).toHaveValue("40"))
    expect(within(section).getByLabelText("Nasdaq-100 target")).toHaveValue("35")
    expect(within(section).getByLabelText("Tech target")).toHaveValue("25")
    expect(screen.getByLabelText("Opportunity cap")).toHaveValue("30")
    expect(screen.getByLabelText("Opportunity cap")).not.toHaveAttribute("aria-invalid")
    vi.mocked(api.getBuckets).mockResolvedValue(bucketsFixture)
  })

  it("masks the ntfy topic until revealed", async () => {
    renderSettings()
    const topic = await screen.findByLabelText("ntfy topic")
    expect(topic).toHaveAttribute("type", "password")
    fireEvent.click(screen.getByRole("button", { name: "Show topic" }))
    expect(topic).toHaveAttribute("type", "text")
    expect(topic).toHaveValue("advisor-s3cretTopic123")
  })

  it("offers the subscribe link only for an absolute http(s) ntfy server", async () => {
    renderSettings()
    expect(await screen.findByRole("link", { name: "Open subscribe link" }))
      .toHaveAttribute("href", "https://ntfy.sh/advisor-s3cretTopic123")
    fireEvent.change(screen.getByLabelText("ntfy server"), { target: { value: "ntfy.example.org" } })
    expect(screen.queryByRole("link", { name: "Open subscribe link" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument()
    expect(screen.getByText(/Set the ntfy server to a full address/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText("ntfy server"), { target: { value: "javascript:alert(1)" } })
    expect(screen.queryByRole("link", { name: "Open subscribe link" })).not.toBeInTheDocument()
  })

  it("reports a test notification per channel", async () => {
    vi.mocked(api.testNotify).mockImplementation(async (ch) => ({ ok: ch === "pc" }))
    renderSettings()
    fireEvent.click(await screen.findByRole("button", { name: "Send test to this PC" }))
    expect(await screen.findByText("Sent. Check your screen.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Send test to phone" }))
    expect(await screen.findByText(/Couldn't send/)).toBeInTheDocument()
    expect(api.testNotify).toHaveBeenCalledWith("phone")
  })
})
