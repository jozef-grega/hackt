import { type ReactNode, useState } from "react"
import { Check, X } from "lucide-react"
import { Link } from "react-router"
import { TradeForm } from "@/components/TradeForm"
import { Button } from "@/components/ui/button"
import { useSaveSettings, useSetup } from "@/hooks/queries"
import type { SetupStatus, SetupStepKey } from "@/lib/types"
import { cn } from "@/lib/utils"

const PROFILE_NAME = { cautious: "Cautious", balanced: "Balanced", growth: "Growth" } as const

function Step({ n, done, title, children }: { n: number; done: boolean; title: ReactNode; children?: ReactNode }) {
  return (
    <li className={cn("flex items-start gap-3 py-3", done && "opacity-70")}>
      <span aria-hidden className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular",
        done ? "border-gain/50 bg-gain/15 text-gain" : "border-brass/50 text-brass",
      )}>
        {done ? <Check className="size-4" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium", done && "line-through decoration-muted-foreground/50")}>
          {title}<span className="sr-only">{done ? " (done)" : " (to do)"}</span>
        </p>
        {!done && children && <div className="mt-1.5 flex flex-col gap-2 text-[0.8125rem] text-muted-foreground">{children}</div>}
      </div>
    </li>
  )
}

const Actions = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-2">{children}</div>

function Checklist({ setup }: { setup: SetupStatus }) {
  const save = useSaveSettings()
  const [recording, setRecording] = useState(false)
  const done = (k: SetupStepKey) => setup.steps.find((s) => s.key === k)?.done ?? false
  const xtbLeft = setup.steps.find((s) => s.key === "xtb")?.remaining ?? 0
  const left = setup.steps.filter((s) => !s.done).length
  const profile = setup.risk_profile ? PROFILE_NAME[setup.risk_profile] : "Balanced"

  return (
    <section aria-labelledby="getting-started" className="flex min-w-0 flex-col gap-1 rounded-lg border border-dashed border-brass/40 bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="getting-started" className="text-lg font-semibold">Getting started</h2>
          <p className="text-sm text-muted-foreground">
            {left} of {setup.steps.length} steps left, so the advice fits you and what you can buy on XTB.
          </p>
        </div>
        <Button size="sm" variant="ghost" aria-label="Hide the getting started list" disabled={save.isPending}
                onClick={() => save.mutate({ setup_dismissed: true })}>
          <X aria-hidden />Hide
        </Button>
      </div>
      <ol className="divide-y">
        <Step n={1} done={done("xtb")} title="Confirm which instruments you can buy on XTB">
          <p>
            The starter list assumes all of them are on XTB. Check each on XTB and answer yes or no; only the ones you
            confirm get suggested. {xtbLeft > 0 && <span className="font-medium text-foreground">{xtbLeft} left to check.</span>}
          </p>
          <Actions><Button asChild size="sm"><Link to="/setup/xtb">Check them now</Link></Button></Actions>
        </Step>
        <Step n={2} done={done("profile")} title="Pick your risk profile">
          <p>It sets how your long-term money is split and how much may go to short-term ideas. You have {profile} now.</p>
          <Actions>
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutate({ setup_profile_confirmed: true })}>
              Keep {profile}
            </Button>
            <Button asChild size="sm" variant="outline"><Link to="/settings#risk">Choose another</Link></Button>
          </Actions>
        </Step>
        <Step n={3} done={done("notifications")} title="Get ideas and alerts on your phone">
          <p>Install the free ntfy app, then in Settings press "Send test to phone" and subscribe to the address it shows.</p>
          <Actions>
            <Button asChild size="sm" variant="outline"><Link to="/settings#notifications">Set it up</Link></Button>
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutate({ setup_notifications_done: true })}>
              Done
            </Button>
            <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => save.mutate({ setup_notifications_done: true })}>
              Skip
            </Button>
          </Actions>
        </Step>
        <Step n={4} done={done("holdings")} title="Record what you already own">
          <p>Enter each buy you've made on XTB, so plans and gains start from what you really hold.</p>
          <Actions>
            <Button size="sm" onClick={() => setRecording(true)}>Record a trade</Button>
            <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => save.mutate({ setup_holdings_done: true })}>
              I don't own anything yet
            </Button>
          </Actions>
        </Step>
      </ol>
      {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
      <TradeForm open={recording} onOpenChange={setRecording} />
    </section>
  )
}

/** The first-days checklist on the Dashboard; gone once every step is done or you hide it. */
export function GettingStarted() {
  const setup = useSetup()
  if (!setup.data || setup.data.complete || setup.data.dismissed) return null
  return <Checklist setup={setup.data} />
}
