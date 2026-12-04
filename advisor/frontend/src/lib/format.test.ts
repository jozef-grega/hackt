import { describe, expect, it } from "vitest"
import { formatDate, formatDateTime, formatEur, formatPct, parseDate } from "./format"

const norm = (s: string) => s.replace(/[\u00a0\u202f]/g, " ")

describe("formatEur", () => {
  it("uses sk-SK grouping, decimal comma and a euro suffix", () => {
    expect(norm(formatEur(1234.5))).toBe("1 234,50 €")
  })
  it("formats negatives and zero", () => {
    expect(norm(formatEur(-25))).toBe("-25,00 €")
    expect(norm(formatEur(0))).toBe("0,00 €")
  })
  it("shows a dash for missing values", () => {
    expect(formatEur(null)).toBe("—")
    expect(formatEur(undefined)).toBe("—")
  })
  it("shows a dash for non-finite numbers", () => {
    expect(formatEur(Number.NaN)).toBe("—")
    expect(formatEur(Number.POSITIVE_INFINITY)).toBe("—")
    expect(formatEur(Number.NEGATIVE_INFINITY)).toBe("—")
  })
  it("can show an explicit sign", () => {
    expect(norm(formatEur(12, { signed: true }))).toBe("+12,00 €")
  })
})

describe("formatPct", () => {
  it("takes percentage points by default", () => {
    expect(norm(formatPct(12.345))).toBe("12,3 %")
  })
  it("accepts fractions", () => {
    expect(norm(formatPct(0.2, { fraction: true }))).toBe("20,0 %")
  })
  it("can show an explicit sign", () => {
    expect(norm(formatPct(4, { signed: true }))).toBe("+4,0 %")
    expect(norm(formatPct(-4, { signed: true }))).toBe("-4,0 %")
  })
  it("shows a dash for missing and non-finite values", () => {
    expect(formatPct(null)).toBe("—")
    expect(formatPct(Number.NaN)).toBe("—")
    expect(formatPct(Number.POSITIVE_INFINITY)).toBe("—")
  })
})

describe("formatDate", () => {
  it("formats an ISO date without shifting the day", () => {
    expect(norm(formatDate("2026-12-03"))).toBe("3. 12. 2026")
  })
  it("formats Date objects", () => {
    expect(norm(formatDate(new Date(2026, 0, 9)))).toBe("9. 1. 2026")
  })
  it("shows a dash for missing values", () => {
    expect(formatDate(null)).toBe("—")
  })
})

describe("parseDate", () => {
  it("reads a date-only string as a local calendar day", () => {
    const d = parseDate("2026-12-02")
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 2, 0])
  })
  it("reads an offset-less date-time as UTC (the backend sends naive UTC)", () => {
    expect(parseDate("2026-12-02T22:30:00").toISOString()).toBe("2026-12-02T22:30:00.000Z")
    expect(parseDate("2026-12-02T22:30:00.123456").getTime()).toBe(Date.UTC(2026, 11, 2, 22, 30, 0, 123))
    expect(parseDate("2026-12-02 22:30").toISOString()).toBe("2026-12-02T22:30:00.000Z")
  })
  it("keeps an explicit offset", () => {
    expect(parseDate("2026-12-02T22:30:00Z").toISOString()).toBe("2026-12-02T22:30:00.000Z")
    expect(parseDate("2026-12-02T23:30:00+01:00").toISOString()).toBe("2026-12-02T22:30:00.000Z")
  })
  it("formats a naive UTC date-time in local time", () => {
    const local = new Date(Date.UTC(2026, 11, 2, 22, 30))
    expect(formatDateTime("2026-12-02T22:30:00")).toBe(formatDateTime(local))
  })
})
