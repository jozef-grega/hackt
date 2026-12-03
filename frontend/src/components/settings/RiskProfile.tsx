import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { useSetRiskProfile } from "@/hooks/queries"
import { FIELD_ERROR } from "@/lib/controls"
import type { Allocation, RiskProfile as Profile, Settings } from "@/lib/types"
import { cn } from "@/lib/utils"
import { SettingsSection } from "./fields"

const PROFILES: { key: Profile; name: string; blurb: string }[] = [
  { key: "cautious", name: "Cautious", blurb: "Mostly the whole world, a little tech." },
  { key: "balanced", name: "Balanced", blurb: "A world core with a real tilt to growth." },
  { key: "growth", name: "Growth", blurb: "Leans on Nasdaq-100 and tech. Bigger swings." },
]

const mix = (a: Allocation) => `${a.world} / ${a.nasdaq100} / ${a.tech} %`

/** Presets the default allocation and opportunity cap; nothing else. */
export function RiskProfileSection({ settings, onApplied }: { settings: Settings; onApplied: () => void }) {
  const apply = useSetRiskProfile()
  const [choosing, setChoosing] = useState<Profile | null>(null)
  const current = settings.risk_profile
  const chosen = PROFILES.find((p) => p.key === choosing)

  return (
    <SettingsSection
      id="risk"
      title="Risk profile"
      description="A starting point for your target allocation (world / Nasdaq-100 / tech) and your opportunity cap. You can fine-tune both below."
    >
      <div role="radiogroup" aria-label="Risk profile" className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
        {PROFILES.map((p) => {
          const active = p.key === current
          return (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => !active && setChoosing(p.key)}
              className={cn(
                "flex flex-col items-start gap-1 rounded-md border px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                active ? "border-brass/60 bg-brass/10" : "hover:bg-muted/50",
              )}
            >
              <span className="flex w-full items-baseline justify-between gap-2">
                <span className="font-display text-base font-semibold">{p.name}</span>
                {active && <span className="text-xs font-medium text-brass">Current</span>}
              </span>
              <span className="text-sm tabular">{mix(settings[`allocation_${p.key}`])}</span>
              <span className="text-xs text-muted-foreground">
                Opportunity cap {settings[`opportunity_cap_${p.key}`]} %. {p.blurb}
              </span>
            </button>
          )
        })}
      </div>

      <Dialog open={chosen !== undefined} onOpenChange={(o) => { if (!o) { setChoosing(null); apply.reset() } }}>
        <DialogContent>
          {chosen && (
            <>
              <DialogTitle>Switch to {chosen.name}?</DialogTitle>
              <DialogDescription>
                Your bucket targets become {mix(settings[`allocation_${chosen.key}`])}, each bucket's preferred instrument
                goes back to the default, and the opportunity cap becomes {settings[`opportunity_cap_${chosen.key}`]} %.
                Nothing is bought or sold.
              </DialogDescription>
              {apply.isError && <p role="alert" className={FIELD_ERROR}>{apply.error.message}</p>}
              <DialogFooter>
                <DialogClose asChild><Button variant="ghost">Cancel</Button></DialogClose>
                <Button disabled={apply.isPending}
                        onClick={() => apply.mutate(chosen.key, { onSuccess: () => { setChoosing(null); onApplied() } })}>
                  {apply.isPending ? "Switching…" : `Switch to ${chosen.name}`}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </SettingsSection>
  )
}
