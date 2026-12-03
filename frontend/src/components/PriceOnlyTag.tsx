import { cn } from "@/lib/utils"

export const PRICE_ONLY_HELP = "No usable fundamentals, so this is based on price alone."

/** Marks a score or signal that fell back to price data only (spec §11b). */
export function PriceOnlyTag({ className }: { className?: string }) {
  return (
    <span
      title={PRICE_ONLY_HELP}
      className={cn("inline-flex h-5 shrink-0 items-center rounded-sm border border-dashed px-1.5 text-[0.6875rem] font-medium text-muted-foreground", className)}
    >
      price-only
    </span>
  )
}
