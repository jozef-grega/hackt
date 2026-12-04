import { Info } from "lucide-react"
import { cn } from "@/lib/utils"

export const DISCLAIMER_TEXT = "Not financial advice. Data may be delayed or incomplete — verify before you trade on XTB."

/** Standing note for every screen that shows advice. */
export function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cn("flex items-start gap-2 text-xs leading-relaxed text-muted-foreground", className)}>
      <Info aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{DISCLAIMER_TEXT}</span>
    </p>
  )
}
