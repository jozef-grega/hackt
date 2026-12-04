import { useEffect, useState } from "react"
import { useSearchParams } from "react-router"
import { Disclaimer } from "@/components/Disclaimer"
import { FreshnessBadge } from "@/components/FreshnessBadge"
import { PageHeader } from "@/components/PageHeader"
import { SignalCard } from "@/components/SignalCard"
import { type TradeDraft, TradeForm } from "@/components/TradeForm"
import { Button } from "@/components/ui/button"
import { useDashboard, useInstruments, useSignals, useUpdateSignal } from "@/hooks/queries"
import { SELL_DETECTORS } from "@/lib/labels"
import type { Signal, SignalStatus } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Term } from "@/components/Term"

type View = "open" | "acted" | "dismissed"

const VIEWS: { key: View; label: string; statuses: SignalStatus[] }[] = [
  { key: "open", label: "To review", statuses: ["new", "seen"] },
  { key: "acted", label: "Acted on", statuses: ["acted"] },
  { key: "dismissed", label: "Dismissed", statuses: ["dismissed"] },
]

const EMPTY: Record<View, string> = {
  open: "Nothing to review. Ideas appear after the evening data update, when a detector finds something worth a look.",
  acted: "No ideas acted on yet. Use \"I bought this\" on an idea to record the trade and track its target and stop.",
  dismissed: "Nothing dismissed.",
}

/** New first, then by score, then newest. */
function byPriority(a: Signal, b: Signal): number {
  if (a.status !== b.status && (a.status === "new" || b.status === "new")) return a.status === "new" ? -1 : 1
  return b.score - a.score || b.date.localeCompare(a.date)
}

/** Rounded to cents, so a prefilled level reads like a typed one. */
const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : null)

function draftFor(s: Signal): TradeDraft {
  const sell = SELL_DETECTORS.has(s.detector)
  return {
    instrument_id: s.instrument?.id,
    side: sell ? "sell" : "buy",
    bucket_tag: "opportunity",
    signal_event_id: s.id,
    target_price: sell ? null : cents(s.payload.exit_target),
    stop_price: sell ? null : cents(s.payload.stop),
  }
}

/** Ideas to review shown before "Show all". */
const TOP_TO_REVIEW = 5

const viewOf = (status: SignalStatus): View => VIEWS.find((v) => v.statuses.includes(status))!.key

export default function Ideas() {
  const [view, setView] = useState<View>("open")
  const [showAll, setShowAll] = useState(false)
  // Notification deep link: /ideas?event=<id> opens the view holding that idea and scrolls to it.
  const [params] = useSearchParams()
  const linked = Number(params.get("event")) || null
  const [handledLink, setHandledLink] = useState<number | null>(null)
  const [trading, setTrading] = useState<Signal | null>(null)
  const signals = useSignals()
  const instruments = useInstruments()
  const dashboard = useDashboard()
  const update = useUpdateSignal()
  // Marking an idea acted on after its trade saved; kept apart so a failure can't read as "nothing saved".
  const markActed = useUpdateSignal()
  const [recorded, setRecorded] = useState<Set<number>>(new Set())
  const [actedFailed, setActedFailed] = useState<{ id: number; message: string } | null>(null)

  const markAsActed = (id: number) => {
    setActedFailed(null)
    markActed.mutate({ id, status: "acted" }, {
      onError: (e) => setActedFailed({ id, message: e.message }),
    })
  }

  const all = signals.data ?? []
  const target = linked === null ? undefined : all.find((s) => s.id === linked)

  // Switch to the target's view once, when the signals have loaded (setState during render, React's
  // "adjust state when props change" pattern).
  if (target && handledLink !== target.id) {
    setHandledLink(target.id)
    setView(viewOf(target.status))
  }

  useEffect(() => {
    if (!target || handledLink !== target.id) return
    document.getElementById(`signal-${target.id}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" })
  }, [target, handledLink, view])

  const current = VIEWS.find((v) => v.key === view)!
  const inView = all.filter((s) => current.statuses.includes(s.status)).sort(byPriority)
  // To review: the strongest few first, so there's a clear place to start; a linked idea is always shown.
  const limited = view === "open" && !showAll && inView.length > TOP_TO_REVIEW
    && !(target && inView.indexOf(target) >= TOP_TO_REVIEW)
  const shown = limited ? inView.slice(0, TOP_TO_REVIEW) : inView
  const currencyOf = (id: number | undefined) => instruments.data?.find((i) => i.id === id)?.currency ?? null

  return (
    <>
      <PageHeader
        title="Ideas"
        description={<><Term k="signal">Signals</Term> worth a look, ranked by <Term k="score">score</Term>. Each shows its reasons, its downside, and how this kind of signal has done before (<Term k="backtest">backtest</Term>).</>}
        actions={dashboard.data
          ? <FreshnessBadge dataAsOf={dashboard.data.data_as_of} sources={dashboard.data.sources} />
          : dashboard.isError && (
            <div role="status" aria-label="Data freshness" data-state="failed"
                 title={`Couldn't load data status: ${dashboard.error.message}`}
                 className="inline-flex items-center gap-2 rounded-md border border-warn/60 bg-warn/15 px-2.5 py-1.5 text-[0.8125rem] text-warn">
              <span aria-hidden className="size-1.5 rounded-full bg-warn" />
              Data date unknown, status didn't load
              <Button size="xs" variant="ghost" className="text-warn" onClick={() => void dashboard.refetch()}>Retry</Button>
            </div>
          )}
      />

      <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
        {VIEWS.map((v) => {
          const count = all.filter((s) => v.statuses.includes(s.status)).length
          return (
            <button
              key={v.key}
              type="button"
              aria-pressed={view === v.key}
              onClick={() => setView(v.key)}
              className={cn(
                "inline-flex h-8 items-center gap-2 rounded-full border px-3.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                view === v.key ? "border-brass/50 bg-brass/10 font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v.label}
              <span className="tabular text-xs text-muted-foreground">{signals.data ? count : ""}</span>
            </button>
          )
        })}
      </div>

      <Disclaimer />

      {actedFailed && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span className="text-destructive">
            Trade saved, but the idea couldn't be marked as acted on: {actedFailed.message}
          </span>
          <Button size="sm" variant="outline" disabled={markActed.isPending} onClick={() => markAsActed(actedFailed.id)}>Retry</Button>
        </div>
      )}

      {update.isError && (
        <p role="alert" className="text-sm text-destructive first-letter:uppercase">
          Couldn't update the idea: {update.error.message}
        </p>
      )}

      {signals.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-4">
          <span className="sr-only">Loading ideas…</span>
          {[0, 1].map((i) => <div key={i} aria-hidden className="h-56 animate-pulse rounded-lg bg-muted/40 motion-reduce:animate-none" />)}
        </div>
      ) : signals.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
          <span className="text-warn">Couldn't load ideas: {signals.error.message}.</span>
          <Button size="sm" variant="outline" onClick={() => void signals.refetch()}>Retry</Button>
        </div>
      ) : shown.length === 0 ? (
        <p className="max-w-prose rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">{EMPTY[view]}</p>
      ) : (
        <ul aria-label={current.label} className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
          {shown.map((s) => (
            <li key={s.id} id={`signal-${s.id}`} data-highlighted={s.id === linked || undefined}
                className={cn("min-w-0 scroll-mt-20 rounded-lg", s.id === linked && "ring-2 ring-brass ring-offset-2 ring-offset-background")}>
              <SignalCard
                signal={s}
                currency={currencyOf(s.instrument?.id)}
                recorded={recorded.has(s.id)}
                busy={update.isPending && update.variables?.id === s.id}
                onStatus={(status) => update.mutate({ id: s.id, status })}
                onTrade={() => setTrading(s)}
              />
            </li>
          ))}
        </ul>
      )}

      {limited && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>Showing the {TOP_TO_REVIEW} strongest of {inView.length} ideas to review.</span>
          <Button size="sm" variant="outline" onClick={() => setShowAll(true)}>Show all {inView.length}</Button>
        </div>
      )}

      <TradeForm
        open={trading !== null}
        onOpenChange={(open) => { if (!open) setTrading(null) }}
        initial={trading ? draftFor(trading) : undefined}
        title={trading && SELL_DETECTORS.has(trading.detector) ? `Record the sale of ${trading.instrument?.symbol}` : `Record your ${trading?.instrument?.symbol ?? ""} buy`}
        description="Enter it as it shows in your XTB history. The idea is then marked as acted on."
        onSaved={() => {
          if (!trading) return
          const id = trading.id
          setRecorded((prev) => new Set(prev).add(id))
          markAsActed(id)
        }}
      />
    </>
  )
}
