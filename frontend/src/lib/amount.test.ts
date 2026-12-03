import { describe, expect, it } from "vitest"
import { parseAmount } from "./amount"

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
