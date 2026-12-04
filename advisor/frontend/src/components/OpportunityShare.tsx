import { TriangleAlert } from "lucide-react"
import { formatPct } from "@/lib/format"
import { cn } from "@/lib/utils"

interface OpportunityShareProps {
  /** Percentage points of the portfolio value held in opportunity lots. */
  pct: number
  capPct: number
  exceeded: boolean
  className?: string
}

/**
 * Share of the portfolio in short-term opportunity buys, against the cap that keeps them from
 * crowding out the long-term plan. Over the cap the fill turns coral (amber stays reserved for
 * data problems) and a sentence says what to do; the cap is a warning, never a block.
 */
export function OpportunityShare({ pct, capPct, exceeded, className }: OpportunityShareProps) {
  // The cap sits in the middle of the scale until the share runs past twice the cap.
  const scale = Math.max(capPct * 2, pct, 1)
  const fill = Math.min(100, (pct / scale) * 100)
  const cap = (capPct / scale) * 100
  const capLabel = formatPct(capPct, { digits: 0 })

  return (
    <div data-exceeded={exceeded} className={cn("flex flex-col gap-2.5", className)}>
      <p className="flex items-baseline justify-between gap-3">
        <span className={cn("font-display text-2xl font-semibold tabular", exceeded && "text-loss")}>{formatPct(pct)}</span>
        <span className="text-[0.8125rem] text-muted-foreground">cap {capLabel}</span>
      </p>
      <div
        role="meter"
        aria-label="Opportunity share of portfolio"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct * 10) / 10}
        aria-valuetext={`${formatPct(pct)} of the portfolio, cap ${capLabel}`}
        className="relative h-2.5 rounded-full bg-secondary"
      >
        <span className={cn("absolute inset-y-0 left-0 rounded-full", exceeded ? "bg-loss" : "bg-foreground/45")}
              style={{ width: `${fill}%` }} />
        <span aria-hidden className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
              style={{ left: `${cap}%` }} />
      </div>
      {exceeded ? (
        <p className="flex items-start gap-2 text-[0.8125rem] text-loss">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Above your {capLabel} cap. Short-term ideas now outweigh the limit you set, so put new money into the
            core plan until the share is back under.
          </span>
        </p>
      ) : (
        <p className="text-[0.8125rem] text-muted-foreground">
          Short-term ideas stay under {capLabel} of the portfolio so they don't crowd out the long-term plan.
        </p>
      )}
    </div>
  )
}
