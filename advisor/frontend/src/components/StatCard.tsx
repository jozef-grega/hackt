import type { ReactNode } from "react"
import { Term } from "@/components/Term"
import type { TermKey } from "@/lib/glossary"
import type { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

const TONE_TEXT: Record<Tone, string> = {
  gain: "text-gain",
  loss: "text-loss",
  neutral: "text-muted-foreground",
}

interface StatCardProps {
  label: string
  /** Glossary entry the label explains on hover or click. */
  term?: TermKey
  value: ReactNode
  /** Change or secondary figure, coloured by `tone`. */
  delta?: ReactNode
  tone?: Tone
  /** One short line of context under the value. */
  hint?: ReactNode
  /** The headline figure of a page: larger, with the brass rule. */
  primary?: boolean
  className?: string
}

export function StatCard({ label, term, value, delta, tone = "neutral", hint, primary = false, className }: StatCardProps) {
  return (
    <section
      aria-label={label}
      className={cn(
        "relative flex min-w-0 flex-col gap-1 rounded-lg border bg-card px-4 py-3.5",
        primary && "border-brass/30 pl-5 before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-full before:bg-brass",
        className,
      )}
    >
      <h3 className="font-sans text-[0.8125rem] font-medium tracking-normal text-muted-foreground">{term ? <Term k={term}>{label}</Term> : label}</h3>
      <p
        className={cn(
          "font-display font-semibold tabular leading-none tracking-tight text-foreground",
          primary ? "text-[2.125rem] sm:text-[2.5rem]" : "text-2xl",
        )}
      >
        {value}
      </p>
      {(delta !== undefined || hint) && (
        <p className="flex flex-wrap items-baseline gap-x-2 text-[0.8125rem]">
          {delta !== undefined && <span className={cn("font-medium tabular", TONE_TEXT[tone])}>{delta}</span>}
          {hint && <span className="text-muted-foreground">{hint}</span>}
        </p>
      )}
    </section>
  )
}
