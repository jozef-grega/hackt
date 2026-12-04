import { Fragment, useMemo, useState } from "react"
import { PageHeader } from "@/components/PageHeader"
import { BucketTargets } from "@/components/settings/BucketTargets"
import { FieldGrid, NumberSetting, SettingsSection, ToggleSetting } from "@/components/settings/fields"
import { type SettingKey, type SettingsForm, SettingsFormContext, splitSettingErrors } from "@/components/settings/formContext"
import { NotificationSettings } from "@/components/settings/Notifications"
import { RiskProfileSection } from "@/components/settings/RiskProfile"
import { Button } from "@/components/ui/button"
import { useBuckets, useInstruments, useSaveSettings, useSettings } from "@/hooks/queries"
import { changedSettings } from "@/lib/api"
import { FIELD_ERROR } from "@/lib/controls"
import type { Settings as SettingsData } from "@/lib/types"
import { cn } from "@/lib/utils"

const SECTIONS: [string, string][] = [
  ["risk", "Risk profile"],
  ["allocation", "Target allocation"],
  ["ideas", "Ideas and positions"],
  ["notifications", "Notifications"],
  ["detectors", "Detectors"],
  ["tax", "Tax"],
]

function without<T extends object>(o: T, key: string): T {
  const copy = { ...o }
  delete (copy as Record<string, unknown>)[key]
  return copy
}

const Pulse = ({ className }: { className: string }) =>
  <div aria-hidden className={cn("animate-pulse rounded-lg bg-muted/40 motion-reduce:animate-none", className)} />

function LoadError({ what, message, retry }: { what: string; message: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
      <span className="text-warn">Couldn't load {what}: {message}.</span>
      <Button size="sm" variant="outline" onClick={retry}>Retry</Button>
    </div>
  )
}

function IdeasSection() {
  return (
    <SettingsSection id="ideas" title="Ideas and positions"
                     description="How ideas are sized and how much of your portfolio short-term positions may take.">
      <FieldGrid>
        <NumberSetting k="alert_position_eur" term="position_size" label="Hypothetical position size" unit="€"
                       hint="Ideas show the after-tax result of a position this size." />
        <NumberSetting k="opportunity_cap_pct" term="opportunity_share" label="Opportunity cap" unit="% of portfolio"
                       hint="A warning, not a block, when opportunity positions grow past it." />
        <NumberSetting k="min_order_eur" term="min_order" label="Smallest order" unit="€" hint="Deposit plans fold smaller amounts into larger orders." />
        <NumberSetting k="deposit_cheapness_margin" term="cheapness" label="Use an alternative when cheaper by" unit="points"
                       hint="On the 0 to 100 cheapness score, against the preferred instrument." />
      </FieldGrid>
    </SettingsSection>
  )
}

function DetectorsSection() {
  return (
    <SettingsSection id="detectors" title="Detectors" description="When each detector fires. Higher bars mean fewer, stronger ideas.">
      <FieldGrid>
        <NumberSetting k="quality_dip_drawdown_pct" term="quality_dip" label="Quality dip: drop from the 52-week high" unit="%" />
        <NumberSetting k="rsi_oversold" term="oversold_quality" label="Oversold quality: RSI below" />
        <NumberSetting k="rsi_period" term="rsi" label="RSI period" unit="days" />
        <NumberSetting k="valuation_low_percentile" term="valuation_low" label="Valuation low: cheapest share of its history" unit="%" />
        <NumberSetting k="breakout_volume_multiple" term="trend_breakout" label="Trend breakout: volume against its average" unit="×" />
        <NumberSetting k="breakout_volume_avg_days" term="volume" label="Volume average over" unit="days" />
        <NumberSetting k="drift_threshold_pp" term="allocation_drift" label="Allocation drift: off target by" unit="pp" />
        <NumberSetting k="tax_free_approaching_days" term="tax_free_milestone" label="Tax-free soon: days before" unit="days" />
        <NumberSetting k="alert_cooldown_days" label="Repeat the same alert after" unit="days" />
      </FieldGrid>
    </SettingsSection>
  )
}

function TaxSection() {
  return (
    <SettingsSection id="tax" title="Tax" description="Used for the tax estimates on ideas and in Portfolio. Verify the rates for the current year.">
      <FieldGrid>
        <NumberSetting k="tax_rate_low" rate label="Income tax up to the threshold" />
        <NumberSetting k="tax_threshold_eur" term="tax_threshold" label="Income threshold" unit="€ a year" hint="Verify for the current year." />
        <NumberSetting k="tax_rate_high" rate label="Income tax above the threshold" hint="Verify for the current year." />
        <NumberSetting k="tax_other_income_eur" label="Other taxable income this year" unit="€" hint="Counts toward the threshold." />
        <NumberSetting k="tax_short_term_exemption_eur" term="short_term_exemption" label="Yearly exemption on short-term gains" unit="€" />
        <NumberSetting k="tax_long_term_exemption_cap_eur" term="long_term_cap" label="Yearly cap on tax-free long-term gains" unit="€"
                       hint="For lots held over one year." />
      </FieldGrid>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
        <ToggleSetting k="tax_health_levy_enabled" term="health_levy" label="Health insurance levy" hint="Off unless it applies to you." />
        <NumberSetting k="tax_health_levy_rate" rate label="Levy rate" />
      </div>
    </SettingsSection>
  )
}

function SettingsPage({ settings }: { settings: SettingsData }) {
  const buckets = useBuckets()
  const instruments = useInstruments()
  const save = useSaveSettings()
  const [draft, setDraft] = useState<Partial<SettingsData>>({})
  const [invalid, setInvalid] = useState<Record<string, string>>({})
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const [general, setGeneral] = useState<string[]>([])
  // Remounts the fields so their typed text follows values replaced from outside (discard, risk profile).
  const [formKey, setFormKey] = useState(0)
  const [bucketsKey, setBucketsKey] = useState(0)

  const changes = changedSettings(settings, draft)
  const count = Object.keys(changes).length

  const form = useMemo<SettingsForm>(() => ({
    value: (key) => (key in draft ? draft[key] : settings[key]) as never,
    set: (key, value) => {
      setDraft((d) => ({ ...d, [key]: value }))
      setServerErrors((e) => without(e, key))
      setGeneral([])
    },
    setInvalid: (key, message) => setInvalid((e) => (message ? { ...e, [key]: message } : without(e, key))),
    error: (key: SettingKey) => invalid[key] ?? serverErrors[key],
  }), [draft, settings, invalid, serverErrors])

  const discard = () => {
    setDraft({})
    setInvalid({})
    setServerErrors({})
    setGeneral([])
    save.reset()
    setFormKey((k) => k + 1)
  }

  const submit = () => {
    if (Object.keys(invalid).length) {
      setGeneral(["Fix the highlighted fields first."])
      return
    }
    if (!count) return
    save.mutate(changes, {
      onSuccess: () => { setDraft({}); setServerErrors({}); setGeneral([]) },
      onError: (e) => {
        const { fields, rest } = splitSettingErrors(e.message, Object.keys(settings))
        setServerErrors(fields)
        setGeneral(rest.length ? rest : Object.keys(fields).length ? ["Some values weren't accepted. See the highlighted fields."] : [e.message])
      },
    })
  }

  return (
    <SettingsFormContext.Provider value={form}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[10.5rem_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className="sticky top-10 flex flex-col gap-0.5 border-l text-sm">
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} className="-ml-px block border-l border-transparent py-1 pl-3 text-muted-foreground hover:border-foreground/40 hover:text-foreground">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-col gap-5">
          <RiskProfileSection settings={settings} onApplied={() => {
            setDraft((d) => without(d, "opportunity_cap_pct"))
            // The fields are remounted from the new values, so earlier unreadable input no longer exists.
            setInvalid({})
            setServerErrors((e) => without(e, "opportunity_cap_pct"))
            setGeneral([])
            setFormKey((k) => k + 1)
            setBucketsKey((k) => k + 1)
          }} />

          {buckets.isError ? (
            <LoadError what="your buckets" message={buckets.error.message} retry={() => void buckets.refetch()} />
          ) : instruments.isError ? (
            <LoadError what="instruments" message={instruments.error.message} retry={() => void instruments.refetch()} />
          ) : buckets.data && instruments.data ? (
            <BucketTargets key={`buckets-${bucketsKey}`} buckets={buckets.data} instruments={instruments.data} />
          ) : (
            <Pulse className="h-72" />
          )}

          <Fragment key={`fields-${formKey}`}>
            <IdeasSection />
            <NotificationSettings dirty={count > 0} />
            <DetectorsSection />
            <TaxSection />
          </Fragment>

          <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-popover/95 px-4 py-3 backdrop-blur-md lg:bottom-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-sm font-medium" aria-live="polite">
                {count ? `${count} unsaved ${count === 1 ? "change" : "changes"}` : save.isSuccess ? "Changes saved" : "No changes"}
              </p>
              {general.map((g) => <p key={g} role="alert" className={FIELD_ERROR}>{g}</p>)}
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={discard} disabled={!count && !Object.keys(invalid).length}>Discard</Button>
              <Button onClick={submit} disabled={save.isPending || (!count && !Object.keys(invalid).length)}>{save.isPending ? "Saving…" : "Save changes"}</Button>
            </div>
          </div>
        </div>
      </div>
    </SettingsFormContext.Provider>
  )
}

export default function Settings() {
  const settings = useSettings()
  return (
    <>
      <PageHeader title="Settings" description="Your allocation, how ideas are found and sized, notifications and tax rates." />
      {settings.isError ? (
        <LoadError what="settings" message={settings.error.message} retry={() => void settings.refetch()} />
      ) : settings.data ? (
        <SettingsPage settings={settings.data} />
      ) : (
        <div aria-busy="true" className="flex flex-col gap-4">
          <span className="sr-only">Loading settings…</span>
          <Pulse className="h-40" />
          <Pulse className="h-72" />
        </div>
      )}
    </>
  )
}
