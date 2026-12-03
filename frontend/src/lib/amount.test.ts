import { describe, expect, it } from "vitest"
import { ambiguousAmount, parseAmount } from "./amount"

describe("parseAmount", () => {
  it.each([
    ["1000", 1000],
    ["1 000", 1000],
    ["1 000", 1000],
    ["1000,50", 1000.5],
    ["1000.50", 1000.5],
    ["250,5", 250.5],
    ["0,75", 0.75],
    ["1.000", 1000],
    ["1,000", 1000],
    ["12.345.678", 12_345_678],
    ["1.000,50", 1000.5],
    ["1,000.50", 1000.5],
    ["1 000,50 €", 1000.5],
    ["€ 500", 500],
    ["  42  ", 42],
  ])("reads %j as %d", (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected)
  })

  it.each([
    "", "   ", "abc", "1.000.5", "1,000,5", "1.00.000", "1.000,000", "1,000.5.0", "1,000,50", "1.000.50",
    "1000,505", "0.500", ".5", "5.", "-5", "1e3", "1 0", "12 34",
  ])("rejects %j as ambiguous or not an amount", (raw) => {
    expect(parseAmount(raw)).toBeNull()
  })
})

describe("parseAmount with more decimals", () => {
  it.each([
    ["0,125", 4, 0.125],
    ["12.3456", 4, 12.3456],
    ["1.000,1234", 4, 1000.1234],
    ["1,1250", 4, 1.125],
    ["1125", 4, 1125],
    ["1 125", 4, 1125],
    ["1.000.000", 6, 1_000_000],
    ["1,125.5", 4, 1125.5],
    ["0.000001", 6, 0.000001],
  ])("reads %j (up to %d decimals) as %d", (raw, digits, expected) => {
    expect(parseAmount(raw, digits)).toBe(expected)
  })

  it("still caps the decimal part", () => {
    expect(parseAmount("1,12345", 4)).toBeNull()
    expect(parseAmount("0,125")).toBeNull()
  })
})

describe("a lone separator before three digits", () => {
  it.each([
    ["1,125", 4], ["1.125", 4], ["12,125", 4],
    ["1,125", 6], ["1.125", 6], ["12,125", 6],
  ])("refuses %j with %d decimals as ambiguous", (raw, digits) => {
    expect(parseAmount(raw, digits)).toBeNull()
    expect(ambiguousAmount(raw, digits)).not.toBeNull()
  })

  it("names both unambiguous spellings", () => {
    expect(ambiguousAmount("1,125", 4)).toBe("Ambiguous — write 1125 or 1,1250")
    expect(ambiguousAmount("12.125", 6)).toBe("Ambiguous — write 12125 or 12.1250")
  })

  it("keeps reading it as thousands for cents-only amounts", () => {
    expect(parseAmount("1,125")).toBe(1125)
    expect(parseAmount("12.125")).toBe(12125)
    expect(ambiguousAmount("1,125")).toBeNull()
  })

  it("is not ambiguous when the reading is clear", () => {
    expect(ambiguousAmount("0,125", 4)).toBeNull()
    expect(ambiguousAmount("1,12", 4)).toBeNull()
    expect(ambiguousAmount("abc", 4)).toBeNull()
  })
})
