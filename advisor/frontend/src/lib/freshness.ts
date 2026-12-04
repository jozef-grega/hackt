import { parseDate } from "./format"
import type { SourceStatus } from "./types"

/** Data older than this many days is shown as stale. */
export const STALE_AFTER_DAYS = 5

export type Freshness = "fresh" | "stale" | "failed"

const DAY_MS = 86_400_000

function dayNumber(d: Date): number {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS)
}

/** Whole calendar days between the data date and `now` (0 = today). */
export function ageInDays(dataAsOf: string | Date, now: Date = new Date()): number {
  return dayNumber(now) - dayNumber(parseDate(dataAsOf))
}

/** A source whose most recent attempt failed (or that has never succeeded). */
export function hasFailed(s: SourceStatus): boolean {
  if (!s.last_failure) return false
  if (!s.last_success) return true
  return parseDate(s.last_failure).getTime() > parseDate(s.last_success).getTime()
}

export function freshnessOf(dataAsOf: string | Date | null | undefined, sources: SourceStatus[] = [],
                            now: Date = new Date()): Freshness {
  if (sources.some(hasFailed)) return "failed"
  if (!dataAsOf || ageInDays(dataAsOf, now) > STALE_AFTER_DAYS) return "stale"
  return "fresh"
}
