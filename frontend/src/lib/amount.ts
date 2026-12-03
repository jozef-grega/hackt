const PLAIN = /^(\d+)(?:[.,](\d{1,2}))?$/
/** 1–3 leading digits, then groups of three joined by one separator, then an optional 1–2 digit decimal part. */
const GROUPED = /^([1-9]\d{0,2}(?:([ .,])\d{3})(?:\2\d{3})*)(?:([.,])(\d{1,2}))?$/

/**
 * Read a typed EUR amount, in Slovak or English style: "1000", "1 000", "1000,50", "1000.50",
 * "1.000" / "1,000" (a lone separator followed by exactly three digits is a thousands separator),
 * "1.000,50", "1,000.50". Returns null for anything ambiguous ("1.000.5", "0.500") or not an amount.
 */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/€/g, "").replace(/[  ]/g, " ").trim()
  // A lone separator with exactly three digits after it is grouping, so try GROUPED first.
  const g = GROUPED.exec(s)
  if (g) {
    const [, int, group, dec, frac] = g
    if (dec && dec === group) return null
    return Number(`${int.split(group).join("")}.${frac ?? "0"}`)
  }
  const p = PLAIN.exec(s)
  if (p) return Number(`${p[1]}.${p[2] ?? "0"}`)
  return null
}
