const patterns = new Map<number, { plain: RegExp; grouped: RegExp }>()

function patternsFor(maxDecimals: number) {
  let p = patterns.get(maxDecimals)
  if (!p) {
    const frac = String.raw`\d{1,${maxDecimals}}`
    p = {
      plain: new RegExp(String.raw`^(\d+)(?:[.,](${frac}))?$`),
      /** 1–3 leading digits, then groups of three joined by one separator, then an optional decimal part. */
      grouped: new RegExp(String.raw`^([1-9]\d{0,2}(?:([ .,])\d{3})(?:\2\d{3})*)(?:([.,])(${frac}))?$`),
    }
    patterns.set(maxDecimals, p)
  }
  return p
}

/**
 * Read a typed amount, in Slovak or English style: "1000", "1 000", "1000,50", "1000.50",
 * "1.000" / "1,000" (a lone separator followed by exactly three digits is a thousands separator),
 * "1.000,50", "1,000.50". Returns null for anything ambiguous ("1.000.5", "0.500") or not an amount.
 *
 * `maxDecimals` (default 2, cents) allows longer decimal parts for prices and quantities; the
 * three-digit grouping rule still wins, so "1,125" is 1125 and "0,125" is 0.125.
 */
export function parseAmount(raw: string, maxDecimals = 2): number | null {
  const s = raw.replace(/€/g, "").replace(/[  ]/g, " ").trim()
  const { plain, grouped } = patternsFor(Math.max(1, Math.floor(maxDecimals)))
  // A lone separator with exactly three digits after it is grouping, so try the grouped form first.
  const g = grouped.exec(s)
  if (g) {
    const [, int, group, dec, frac] = g
    if (dec && dec === group) return null
    return Number(`${int.split(group).join("")}.${frac ?? "0"}`)
  }
  const p = plain.exec(s)
  if (p) return Number(`${p[1]}.${p[2] ?? "0"}`)
  return null
}
