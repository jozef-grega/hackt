import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError, changedSettings, listInstruments, saveSettings } from "./api"
import type { Settings } from "./types"

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }))
  vi.stubGlobal("fetch", fn)
  return fn
}

afterEach(() => vi.unstubAllGlobals())

describe("api client", () => {
  it("drops empty filters from the query string", async () => {
    const fetch = mockFetch(200, [])
    await listInstruments({ type: "etf", ucits: true, q: "", theme: undefined })
    expect(fetch).toHaveBeenCalledWith("/api/instruments?type=etf&ucits=true", expect.anything())
  })

  it("raises ApiError with the backend detail", async () => {
    mockFetch(422, { detail: "bucket targets must sum to 100" })
    await expect(saveSettings({ min_order_eur: 30 })).rejects.toEqual(
      expect.objectContaining({ status: 422, message: "bucket targets must sum to 100" }),
    )
    await expect(saveSettings({})).rejects.toBeInstanceOf(ApiError)
  })
})

describe("changedSettings", () => {
  const original = {
    min_order_eur: 25,
    allocation_balanced: { world: 60, nasdaq100: 25, tech: 15 },
    risk_profile: "balanced",
  } as unknown as Settings

  it("keeps only changed keys and ignores key order in objects", () => {
    expect(changedSettings(original, {
      min_order_eur: 25,
      allocation_balanced: { tech: 15, nasdaq100: 25, world: 60 },
      risk_profile: "growth",
    })).toEqual({})
    expect(changedSettings(original, { min_order_eur: 30 })).toEqual({ min_order_eur: 30 })
  })
})
