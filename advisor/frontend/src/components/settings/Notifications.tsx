import { useState } from "react"
import { Copy, Eye, EyeOff, Send } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { keys, useTestNotify } from "@/hooks/queries"
import { HINT, INPUT, LABEL } from "@/lib/controls"
import { DETECTOR_LABELS } from "@/lib/labels"
import type { NotifyChannel } from "@/lib/types"
import { cn } from "@/lib/utils"
import { FieldGrid, NumberSetting, SettingsSection, TextSetting, TimeSetting, ToggleSetting } from "./fields"
import { useSettingsForm } from "./formContext"

type TestResult = { ok: true } | { ok: false; message: string }

const SENT: Record<NotifyChannel, string> = { pc: "Sent. Check your screen.", phone: "Sent. Check your phone." }
const NOT_SENT: Record<NotifyChannel, string> = {
  pc: "Couldn't send. Windows notifications may be off for this app.",
  phone: "Couldn't send. Check the ntfy server and topic, and that this PC is online.",
}

function useClipboard() {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 2000)
    } catch {
      setCopied(`${what}-failed`)
    }
  }
  return { copied, copy }
}

function TestButton({ channel, label, dirty }: { channel: NotifyChannel; label: string; dirty: boolean }) {
  const test = useTestNotify()
  const qc = useQueryClient()
  const [result, setResult] = useState<TestResult | null>(null)
  const run = () => {
    setResult(null)
    test.mutate(channel, {
      onSuccess: (r) => setResult(r.ok ? { ok: true } : { ok: false, message: NOT_SENT[channel] }),
      onError: (e) => setResult({ ok: false, message: e.message }),
      // The first phone send generates the ntfy topic, so show it.
      onSettled: () => void qc.invalidateQueries({ queryKey: keys.settings }),
    })
  }
  return (
    <div className="flex flex-col gap-1">
      <Button size="sm" variant="outline" onClick={run} disabled={test.isPending} className="self-start">
        <Send aria-hidden />{test.isPending ? "Sending…" : label}
      </Button>
      <p aria-live="polite" className={cn("text-xs", result?.ok ? "text-gain" : "text-destructive first-letter:uppercase")}>
        {result && (result.ok ? SENT[channel] : result.message)}
        {!result && dirty && <span className="text-muted-foreground">Tests use your saved settings.</span>}
      </p>
    </div>
  )
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname)
  } catch {
    return false
  }
}

function NtfyTopic() {
  const form = useSettingsForm()
  const [shown, setShown] = useState(false)
  const { copied, copy } = useClipboard()
  const topic = form.value("ntfy_topic")
  const server = form.value("ntfy_server").trim().replace(/\/+$/, "")
  // Only an absolute http(s) URL; anything else would send the secret topic somewhere unintended.
  const serverOk = isHttpUrl(server)
  const link = topic && serverOk ? `${server}/${encodeURIComponent(topic)}` : null
  const error = form.error("ntfy_topic")

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor="ntfy-topic" className={LABEL}>ntfy topic</label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="ntfy-topic"
          type={shown ? "text" : "password"}
          value={topic ?? ""}
          placeholder="Created with the first phone notification"
          onChange={(e) => form.set("ntfy_topic", e.target.value || null)}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby="ntfy-topic-msg"
          className={cn(INPUT, "max-w-72 flex-1")}
        />
        <Button size="icon-sm" variant="ghost" aria-label={shown ? "Hide topic" : "Show topic"} aria-pressed={shown}
                onClick={() => setShown((s) => !s)}>
          {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Copy topic" disabled={!topic}
                onClick={() => topic && void copy("topic", topic)}>
          <Copy aria-hidden />
        </Button>
      </div>
      <p id="ntfy-topic-msg" className={error ? "text-[0.8125rem] text-destructive" : HINT}>
        {error ?? "Anyone who knows the topic can read your alerts, so keep it private. Alerts never include amounts."}
      </p>
      {topic && !serverOk && (
        <p className="mt-1 text-[0.8125rem] text-muted-foreground">
          Set the ntfy server to a full address, such as https://ntfy.sh, to get a subscribe link.
        </p>
      )}
      {link && (
        <div className="mt-1 flex flex-col gap-1.5 rounded-md border border-dashed px-3 py-2.5">
          <p className="text-[0.8125rem]">
            On your phone, install the ntfy app and subscribe to this topic, or open the subscribe link there.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <a href={link} target="_blank" rel="noreferrer" className="text-sm font-medium text-brass hover:underline">
              Open subscribe link
            </a>
            <Button size="sm" variant="ghost" onClick={() => void copy("link", link)}>
              <Copy aria-hidden />Copy link
            </Button>
          </div>
        </div>
      )}
      <p aria-live="polite" className="text-xs text-muted-foreground">
        {copied === "topic" && "Topic copied."}
        {copied === "link" && "Link copied."}
        {copied?.endsWith("-failed") && "Couldn't copy. Show the topic and copy it by hand."}
      </p>
    </div>
  )
}

function DetectorToggles() {
  const form = useSettingsForm()
  const detectors = form.value("notify_detectors")
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-3 text-sm font-medium">Alert me about</legend>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Object.keys(detectors).map((d) => (
          <label key={d} className="flex items-center gap-2.5 text-sm">
            <Switch checked={detectors[d]} aria-label={DETECTOR_LABELS[d] ?? d}
                    onCheckedChange={(v) => form.set("notify_detectors", { ...detectors, [d]: v })} />
            {DETECTOR_LABELS[d] ?? d}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function NotificationSettings({ dirty }: { dirty: boolean }) {
  const form = useSettingsForm()
  const enabled = form.value("notify_enabled")
  return (
    <SettingsSection
      id="notifications"
      title="Notifications"
      description="Alerts are rare by design: only ideas above your minimum score, a few a day at most, and none in quiet hours."
    >
      <ToggleSetting k="notify_enabled" label="Notifications on"
                     hint={enabled ? "Turn off to silence every alert and reminder." : "Every alert and reminder is off."} />

      <div className={cn("flex flex-col gap-5", !enabled && "opacity-60")}>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-md border p-3.5">
            <ToggleSetting k="notify_pc" label="This PC" hint="Windows notifications while the app runs." />
            <TestButton channel="pc" label="Send test to this PC" dirty={dirty} />
          </div>
          <div className="flex flex-col gap-3 rounded-md border p-3.5">
            <ToggleSetting k="notify_phone" label="Phone" hint="Push through ntfy." />
            <TestButton channel="phone" label="Send test to phone" dirty={dirty} />
          </div>
        </div>

        <DetectorToggles />

        <FieldGrid>
          <NumberSetting k="notify_min_score" term="score" label="Minimum score" hint="Out of 100." />
          <NumberSetting k="notify_max_per_day" label="Most alerts a day" />
          <div className="flex gap-4">
            <TimeSetting k="notify_quiet_start" label="Quiet from" />
            <TimeSetting k="notify_quiet_end" label="Until" />
          </div>
        </FieldGrid>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
          <ToggleSetting k="notify_weekly_digest" label="Weekly digest" hint="A summary of the week's top ideas." />
          <ToggleSetting k="notify_monthly_deposit_reminder" label="Monthly deposit reminder" hint="On the 1st of each month." />
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 border-t pt-5 md:grid-cols-2">
          <TextSetting k="ntfy_server" label="ntfy server" hint="Use your own server, or keep the public one." placeholder="https://ntfy.sh" />
          <NtfyTopic />
        </div>
      </div>
    </SettingsSection>
  )
}
