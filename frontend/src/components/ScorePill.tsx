import { type ScoreTier, scoreTier } from "@/lib/tone"
import { cn } from "@/lib/utils"

const TIER: Record<ScoreTier, { pill: string; bar: string }> = {
  strong: { pill: "border-brass/50 bg-brass/15 text-brass", bar: "bg-brass" },
  moderate: { pill: "border-border bg-secondary text-foreground", bar: "bg-brass/60" },
  weak: { pill: "border-border bg-transparent text-muted-foreground", bar: "bg-muted-foreground/50" },
}

interface ScorePillProps {
  score: number
  className?: string
}

/** Signal score with a fill bar; colour follows the tier, the number is always shown. */
export function ScorePill({ score, className }: ScorePillProps) {
  const value = Math.round(Math.min(100, Math.max(0, score)))
  const tier = scoreTier(value)
  return (
    <span
      role="img"
      aria-label={`Score ${value} of 100`}
      data-tier={tier}
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border pr-2.5 pl-2 text-xs font-semibold tabular",
        TIER[tier].pill,
        className,
      )}
    >
      <span aria-hidden className="relative h-1 w-6 overflow-hidden rounded-full bg-current/15">
        <span className={cn("absolute inset-y-0 left-0 rounded-full", TIER[tier].bar)} style={{ width: `${value}%` }} />
      </span>
      {value}
    </span>
  )
}
