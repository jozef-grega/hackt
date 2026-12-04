import { AlertTriangle, ArrowRight, BellRing, CheckCircle2, Hourglass, Lightbulb, PiggyBank, RefreshCw } from "lucide-react"
import { Link } from "react-router"
import { Button } from "@/components/ui/button"
import { useActions } from "@/hooks/queries"
import type { Action } from "@/lib/types"
import { cn } from "@/lib/utils"

const ICON: Record<Action["kind"], typeof BellRing> = {
  sell: BellRing, stale: RefreshCw, cap: AlertTriangle, ideas: Lightbulb, deposit: PiggyBank,
  tax_free: Hourglass, ok: CheckCircle2,
}

const TONE: Record<Action["tone"], { row: string; icon: string }> = {
  urgent: { row: "border-loss/40 bg-loss/10", icon: "bg-loss/20 text-loss" },
  warn: { row: "border-warn/40 bg-warn/10", icon: "bg-warn/20 text-warn" },
  action: { row: "border-brass/30 bg-brass/[0.06]", icon: "bg-brass/15 text-brass" },
  info: { row: "border-border bg-background/40", icon: "bg-secondary text-muted-foreground" },
  ok: { row: "border-gain/30 bg-gain/[0.06]", icon: "bg-gain/15 text-gain" },
}

function ActionRow({ action, first }: { action: Action; first: boolean }) {
  const Icon = ICON[action.kind]
  const tone = TONE[action.tone]
  return (
    <li>
      <Link to={action.link}
            className={cn("group flex items-start gap-3 rounded-lg border px-3.5 py-3 transition-colors hover:border-brass/50",
                           tone.row, first && "py-3.5")}>
        <span aria-hidden className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-full", tone.icon)}>
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block font-semibold leading-snug", first ? "text-base" : "text-sm")}>{action.title}</span>
          {action.detail && <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">{action.detail}</span>}
        </span>
        <ArrowRight aria-hidden className="mt-1.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-brass" />
      </Link>
    </li>
  )
}

/** The Dashboard's first answer: what deserves your attention today, most important first. */
export function WhatToDoNow({ className }: { className?: string }) {
  const actions = useActions()
  return (
    <section aria-labelledby="what-to-do" className={cn("flex min-w-0 flex-col gap-3 rounded-lg border border-brass/30 bg-card p-4 sm:p-5", className)}>
      <h2 id="what-to-do" className="text-lg font-semibold">What to do now</h2>
      {actions.isPending ? (
        <div aria-busy="true" className="h-16 animate-pulse rounded-lg bg-muted/40 motion-reduce:animate-none" />
      ) : actions.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-warn">Couldn't work out today's to-do list: {actions.error.message}.</span>
          <Button size="sm" variant="outline" onClick={() => void actions.refetch()}>Retry</Button>
        </div>
      ) : (
        <ol aria-label="To do, most important first" className="flex flex-col gap-2">
          {actions.data.map((a, i) => <ActionRow key={`${a.kind}-${a.signal_id ?? i}`} action={a} first={i === 0} />)}
        </ol>
      )}
    </section>
  )
}
