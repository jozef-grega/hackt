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

/** One "." or "," between 1–3 digits (no leading zero) and exactly three digits: "1,125", "12.125". */
const LONE_THREE = /^([1-9]\d{0,2})([.,])(\d{3})$/

/** Drop the euro sign, turn no-break and narrow no-break spaces into plain ones, trim. */
const clean = (raw: string) => raw.replace(/€/g, "").replace(/[  ]/g, " ").trim()

/**
 * Read a typed amount, in Slovak or English style: "1000", "1 000", "1000,50", "1000.50",
 * "1.000" / "1,000" (a lone separator followed by exactly three digits is a thousands separator),
 * "1.000,50", "1,000.50". Returns null for anything ambiguous ("1.000.5", "0.500") or not an amount.
 *
 * `maxDecimals` (default 2, cents) allows longer decimal parts for prices and quantities. Then a lone
 * "." or "," followed by exactly three digits could be a thousands separator or a decimal point, so
 * "1,125" and "12.125" are refused (see `ambiguousAmount`). "0,125" is still 0.125.
 */
export function parseAmount(raw: string, maxDecimals = 2): number | null {
  const s = clean(raw)
  const digits = Math.max(1, Math.floor(maxDecimals))
  if (digits >= 3 && LONE_THREE.test(s)) return null
  const { plain, grouped } = patternsFor(digits)
  // With cents only, a lone separator with exactly three digits after it is grouping, so try that first.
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

/**
 * When `parseAmount(raw, maxDecimals)` refused `raw` only because it could be read two ways, a message
 * that shows both unambiguous spellings: "Ambiguous — write 1125 or 1,1250". Otherwise null.
 */
export function ambiguousAmount(raw: string, maxDecimals = 2): string | null {
  if (Math.floor(maxDecimals) < 3) return null
  const m = LONE_THREE.exec(clean(raw))
  if (!m) return null
  const [, int, sep, frac] = m
  return `Ambiguous — write ${int}${frac} or ${int}${sep}${frac}0`
}
