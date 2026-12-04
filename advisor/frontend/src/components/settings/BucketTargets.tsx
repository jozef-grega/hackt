import { useState } from "react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useSaveBuckets } from "@/hooks/queries"
import { parseAmount } from "@/lib/amount"
import { FIELD_ERROR, HINT, INPUT, LABEL } from "@/lib/controls"
import type { Bucket, InstrumentRow } from "@/lib/types"
import { cn } from "@/lib/utils"
import { SettingsSection } from "./fields"

const pctFmt = new Intl.NumberFormat("sk-SK", { maximumFractionDigits: 2 })

function optionLabel(i: InstrumentRow): string {
  const notes = [!i.xtb_available && "not marked on XTB", i.type === "etf" && !i.ucits && "not UCITS"].filter(Boolean)
  return `${i.symbol} (${i.name})${notes.length ? `, ${notes.join(", ")}` : ""}`
}

interface Row { bucket: Bucket; raw: string }

/** Target mix per bucket, with each bucket's preferred instrument and alternatives. Saved on its own (PUT /buckets). */
export function BucketTargets({ buckets, instruments }: { buckets: Bucket[]; instruments: InstrumentRow[] }) {
  const save = useSaveBuckets()
  const [rows, setRows] = useState<Row[]>(() => buckets.map((b) => ({ bucket: b, raw: String(b.target_pct).replace(".", ",") })))
  const byId = new Map(instruments.map((i) => [i.id, i]))

  const parsed = rows.map((r) => parseAmount(r.raw))
  const unreadable = parsed.some((p) => p === null)
  const sum = Math.round(parsed.reduce<number>((s, p) => s + (p ?? 0), 0) * 100) / 100
  const off = Math.round((100 - sum) * 100) / 100
  const next: Bucket[] = rows.map((r, i) => ({ ...r.bucket, target_pct: parsed[i] ?? r.bucket.target_pct }))
  const dirty = JSON.stringify(next) !== JSON.stringify(buckets)
  const valid = !unreadable && off === 0

  const update = (i: number, change: Partial<Row> | ((b: Bucket) => Partial<Bucket>)) => {
    save.reset()
    setRows((prev) => prev.map((r, j) => {
      if (j !== i) return r
      if (typeof change === "function") return { ...r, bucket: { ...r.bucket, ...change(r.bucket) } }
      return { ...r, ...change }
    }))
  }

  return (
    <SettingsSection
      id="allocation"
      title="Target allocation"
      description="How your core money is split. Each deposit buys the preferred instrument of the buckets furthest below target, or an alternative when it's notably cheaper than its own history."
    >
      <ul className="-mx-4 divide-y border-y sm:-mx-5">
        {rows.map((r, i) => {
          const b = r.bucket
          const id = `bucket-${b.key}`
          const bad = parsed[i] === null
          return (
            <li key={b.key} className="grid grid-cols-[minmax(0,1fr)] gap-4 px-4 py-4 sm:px-5 md:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-target`} className={LABEL}>{b.name} target</label>
                <div className="flex items-center gap-2">
                  <input id={`${id}-target`} inputMode="decimal" autoComplete="off" value={r.raw}
                         onChange={(e) => update(i, { raw: e.target.value })}
                         aria-invalid={bad ? true : undefined}
                         className={cn(INPUT, "w-20 font-display text-base font-semibold")} />
                  <span className="text-sm text-muted-foreground">%</span>
                </div>
                {bad && <p className={FIELD_ERROR}>Enter a number.</p>}
              </div>

              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor={`${id}-preferred`} className={LABEL}>Preferred instrument</label>
                <select id={`${id}-preferred`} value={b.preferred_instrument_id ?? ""} className={INPUT}
                        onChange={(e) => {
                          const pid = e.target.value ? Number(e.target.value) : null
                          update(i, (old) => ({ preferred_instrument_id: pid, alternative_ids: old.alternative_ids.filter((a) => a !== pid) }))
                        }}>
                  <option value="">None</option>
                  {instruments.map((inst) => <option key={inst.id} value={inst.id}>{optionLabel(inst)}</option>)}
                </select>
              </div>

              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor={`${id}-alt`} className={LABEL}>Alternatives</label>
                {b.alternative_ids.length > 0 && (
                  <ul aria-label={`${b.name} alternatives`} className="flex flex-wrap gap-1.5">
                    {b.alternative_ids.map((aid) => (
                      <li key={aid} className="inline-flex h-7 items-center gap-1 rounded-full border bg-secondary pr-1 pl-2.5 text-[0.8125rem]">
                        {byId.get(aid)?.symbol ?? `#${aid}`}
                        <button type="button" aria-label={`Remove ${byId.get(aid)?.symbol ?? aid} from ${b.name}`}
                                onClick={() => update(i, (old) => ({ alternative_ids: old.alternative_ids.filter((a) => a !== aid) }))}
                                className="rounded-full p-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                          <X aria-hidden className="size-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <select id={`${id}-alt`} value="" className={INPUT}
                        onChange={(e) => {
                          const aid = Number(e.target.value)
                          if (aid) update(i, (old) => ({ alternative_ids: [...old.alternative_ids, aid].sort((x, y) => x - y) }))
                        }}>
                  <option value="">Add an alternative…</option>
                  {instruments.filter((inst) => inst.id !== b.preferred_instrument_id && !b.alternative_ids.includes(inst.id))
                    .map((inst) => <option key={inst.id} value={inst.id}>{optionLabel(inst)}</option>)}
                </select>
              </div>
            </li>
          )
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className={cn("font-display text-xl font-semibold tabular", !valid && "text-loss")} aria-live="polite">
            Total {pctFmt.format(sum)} %
          </p>
          {!unreadable && off !== 0 && (
            <p role="alert" className="text-[0.8125rem] text-loss">
              Targets must add up to 100 %. {off > 0 ? `Add ${pctFmt.format(off)} % somewhere.` : `Take ${pctFmt.format(-off)} % off somewhere.`}
            </p>
          )}
          {save.isError && <p role="alert" className={FIELD_ERROR}>{save.error.message}</p>}
          {save.isSuccess && !dirty && <p className={HINT}>Allocation saved.</p>}
        </div>
        <Button disabled={!valid || !dirty || save.isPending} onClick={() => valid && save.mutate(next)}>
          {save.isPending ? "Saving…" : "Save allocation"}
        </Button>
      </div>
    </SettingsSection>
  )
}
