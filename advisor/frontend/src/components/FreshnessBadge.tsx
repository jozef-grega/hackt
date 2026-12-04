import { cn } from "@/lib/utils"
import { formatDate, formatDateTime } from "@/lib/format"
import { ageInDays, type Freshness, freshnessOf, hasFailed, STALE_AFTER_DAYS } from "@/lib/freshness"
import { useNow } from "@/hooks/useNow"
import type { SourceStatus } from "@/lib/types"

const TONE: Record<Freshness, string> = {
  fresh: "text-muted-foreground border-border bg-card/60",
  stale: "text-warn border-warn/45 bg-warn/10",
  failed: "text-warn border-warn/60 bg-warn/15",
}

const DOT: Record<Freshness, string> = {
  fresh: "bg-gain",
  stale: "bg-warn",
  failed: "bg-warn animate-pulse motion-reduce:animate-none",
}

interface FreshnessBadgeProps {
  /** Latest price date (`data_as_of` from the dashboard). */
  dataAsOf: string | Date | null | undefined
  sources?: SourceStatus[]
  /** Single line, for tight spaces such as the mobile top bar. */
  compact?: boolean
  now?: Date
  className?: string
}

/**
 * The data date, always visible. Turns amber when the data is more than five days old
 * or a source's latest fetch failed; failures are named, never hidden.
 */
export function FreshnessBadge({ dataAsOf, sources = [], compact = false, now, className }: FreshnessBadgeProps) {
  const current = useNow()
  const today = now ?? current
  const state = freshnessOf(dataAsOf, sources, today)
  const failed = sources.filter(hasFailed)
  const age = dataAsOf ? ageInDays(dataAsOf, today) : null

  const headline = dataAsOf ? `Data as of ${formatDate(dataAsOf)}` : "No data yet"
  const details: string[] = []
  if (failed.length) details.push(`Source failed: ${failed.map((s) => s.source).join(", ")}`)
  if (!dataAsOf) details.push("Prices load after the first data refresh")
  else if (age !== null && age > STALE_AFTER_DAYS) details.push(`Stale, ${age} days old`)

  const failures = failed.map(
    (s) => `${s.source} failed ${formatDateTime(s.last_failure)}${s.last_error ? `: ${s.last_error}` : ""}`)
  const title = [headline, ...details, ...failures].join("\n")
  // Compact is one line, and still always shows the data date.
  const date = dataAsOf ? formatDate(dataAsOf) : "no data"
  const compactText =
    state === "failed" ? `Source failed, ${date}`
      : state === "stale" ? (dataAsOf ? `Stale, ${date}` : headline)
        : headline

  return (
    <div
      role="status"
      data-state={state}
      title={title}
      className={cn(
        "inline-flex max-w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs leading-tight",
        TONE[state],
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", DOT[state])} />
      {compact ? (
        <span className={cn("min-w-0 truncate tabular", state !== "fresh" && "font-medium")}>{compactText}</span>
      ) : (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={cn("tabular", state === "fresh" ? "text-foreground/80" : "font-medium")}>{headline}</span>
          {details.map((d) => (
            <span key={d} className="opacity-90">{d}</span>
          ))}
        </span>
      )}
    </div>
  )
}
