import { type ReactNode, useId, useState } from "react"
import { Switch } from "@/components/ui/switch"
import { parseAmount } from "@/lib/amount"
import { FIELD_ERROR, HINT, INPUT, LABEL } from "@/lib/controls"
import type { Settings } from "@/lib/types"
import { cn } from "@/lib/utils"
import { TermHint } from "@/components/Term"
import type { TermKey } from "@/lib/glossary"
import { type SettingKey, useSettingsForm } from "./formContext"

type NumberKey = { [K in SettingKey]: Settings[K] extends number ? K : never }[SettingKey]
type BoolKey = { [K in SettingKey]: Settings[K] extends boolean ? K : never }[SettingKey]
type TextKey = { [K in SettingKey]: Settings[K] extends string ? K : never }[SettingKey]

export function SettingsSection({ id, title, description, children, aside }: {
  id: string; title: string; description?: ReactNode; children: ReactNode; aside?: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex min-w-0 scroll-mt-20 flex-col gap-5 rounded-lg border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-prose">
          <h2 id={`${id}-title`} className="text-lg font-semibold">{title}</h2>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** A responsive grid of fields inside a section. */
export function FieldGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3", className)}>{children}</div>
}

function Message({ id, error, hint }: { id: string; error?: string; hint?: ReactNode }) {
  if (error) return <p id={id} className={FIELD_ERROR}>{error}</p>
  if (hint) return <p id={id} className={HINT}>{hint}</p>
  return null
}

const typed = (n: number) => String(n).replace(".", ",")

/**
 * A number setting typed in Slovak or English style. `rate` settings are stored as fractions
 * (0.19) and edited as percentages (19).
 */
export function NumberSetting({ k, label, term, unit, hint, rate = false }: {
  k: NumberKey; label: string; term?: TermKey; unit?: string; hint?: ReactNode; rate?: boolean
}) {
  const form = useSettingsForm()
  const id = useId()
  const stored = form.value(k)
  const toStored = (n: number) => (rate ? Number((n / 100).toFixed(6)) : n)
  const shown = (v: number) => typed(rate ? Number((v * 100).toFixed(4)) : v)
  const [raw, setRaw] = useState(() => shown(stored))
  // Follow values replaced from outside (a risk profile switch, a save), unless the typed text already means it.
  const [synced, setSynced] = useState(stored)
  if (stored !== synced) {
    setSynced(stored)
    const typedValue = parseAmount(raw)
    if (typedValue === null || toStored(typedValue) !== stored) setRaw(shown(stored))
  }
  const error = form.error(k)

  const onChange = (text: string) => {
    setRaw(text)
    const n = parseAmount(text)
    if (n === null) {
      form.setInvalid(k, "Enter a number, such as 20 or 1,5.")
      return
    }
    form.setInvalid(k, null)
    form.set(k, toStored(n))
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="flex items-center gap-1">
        <label htmlFor={id} className={LABEL}>{label}</label>
        {term && <TermHint k={term} />}
      </span>
      <div className="flex items-center gap-2">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={raw}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-msg` : undefined}
          className={cn(INPUT, "max-w-40")}
        />
        {(unit || rate) && <span className="text-sm text-muted-foreground">{rate ? "%" : unit}</span>}
      </div>
      <Message id={`${id}-msg`} error={error} hint={hint} />
    </div>
  )
}

export function ToggleSetting({ k, label, term, hint, disabled }: { k: BoolKey; label: string; term?: TermKey; hint?: ReactNode; disabled?: boolean }) {
  const form = useSettingsForm()
  const id = useId()
  const error = form.error(k)
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Switch id={id} checked={form.value(k)} onCheckedChange={(v) => form.set(k, v)} disabled={disabled}
              aria-labelledby={`${id}-label`} aria-describedby={error || hint ? `${id}-msg` : undefined} className="mt-0.5" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span id={`${id}-label`} className="text-sm">{label}</span>
        {term && <TermHint k={term} />}
        <Message id={`${id}-msg`} error={error} hint={hint} />
      </div>
    </div>
  )
}

export function TimeSetting({ k, label }: { k: TextKey; label: string }) {
  const form = useSettingsForm()
  const id = useId()
  const error = form.error(k)
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>{label}</label>
      <input id={id} type="time" value={form.value(k)} onChange={(e) => e.target.value && form.set(k, e.target.value)}
             aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-msg` : undefined}
             className={cn(INPUT, "w-32")} />
      <Message id={`${id}-msg`} error={error} />
    </div>
  )
}

export function TextSetting({ k, label, hint, placeholder }: { k: TextKey; label: string; hint?: ReactNode; placeholder?: string }) {
  const form = useSettingsForm()
  const id = useId()
  const error = form.error(k)
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>{label}</label>
      <input id={id} value={form.value(k)} onChange={(e) => form.set(k, e.target.value)} placeholder={placeholder}
             autoComplete="off" spellCheck={false}
             aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-msg` : undefined}
             className={INPUT} />
      <Message id={`${id}-msg`} error={error} hint={hint} />
    </div>
  )
}
