const LOCALE = "sk-SK"
const DASH = "—"

const eur = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "EUR" })
const eurSigned = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "EUR", signDisplay: "exceptZero" })

type Num = number | null | undefined

/** Null, undefined, NaN and ±Infinity all render as a dash. */
function missing(n: Num): n is null | undefined {
  return n === null || n === undefined || !Number.isFinite(n)
}

/** `1 234,50 €` (sk-SK; separators are non-breaking spaces). */
export function formatEur(n: Num, opts: { signed?: boolean } = {}): string {
  if (missing(n)) return DASH
  return (opts.signed ? eurSigned : eur).format(n)
}

/**
 * Percentage, one decimal by default: `12,3 %`.
 * Input is percentage points (12.3) unless `fraction` is set (0.123).
 */
export function formatPct(
  n: Num,
  opts: { fraction?: boolean; signed?: boolean; digits?: number } = {},
): string {
  if (missing(n)) return DASH
  const digits = opts.digits ?? 1
  const fmt = new Intl.NumberFormat(LOCALE, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: opts.signed ? "exceptZero" : "auto",
  })
  return fmt.format(opts.fraction ? n : n / 100)
}

/** Plain number in sk-SK style, e.g. prices in their listing currency. */
export function formatNumber(n: Num, digits = 2): string {
  if (missing(n)) return DASH
  return new Intl.NumberFormat(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n)
}

/** A date-time string without `Z` or a `±hh:mm` offset. */
const NAIVE_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/

/**
 * Parse an API date. `YYYY-MM-DD` is a local calendar day (not UTC midnight); a date-time
 * without an offset is UTC, because the backend stores and sends naive UTC timestamps.
 */
export function parseDate(d: string | Date): Date {
  if (d instanceof Date) return d
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d)
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return new Date(NAIVE_DATETIME.test(d) ? `${d.replace(" ", "T")}Z` : d)
}

const dateFmt = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "numeric", year: "numeric" })
const dateTimeFmt = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit",
})

/** `3. 12. 2026` */
export function formatDate(d: string | Date | null | undefined): string {
  if (d === null || d === undefined || d === "") return DASH
  const date = parseDate(d)
  return Number.isNaN(date.getTime()) ? DASH : dateFmt.format(date)
}

/** `3. 12. 2026 22:30` */
export function formatDateTime(d: string | Date | null | undefined): string {
  if (d === null || d === undefined || d === "") return DASH
  const date = parseDate(d)
  return Number.isNaN(date.getTime()) ? DASH : dateTimeFmt.format(date)
}
