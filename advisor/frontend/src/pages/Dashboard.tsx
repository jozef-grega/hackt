import { lazy, type ReactNode, Suspense } from "react"
import { Link } from "react-router"
import { Button } from "@/components/ui/button"
import { DepositPlanner } from "@/components/DepositPlanner"
import { Disclaimer } from "@/components/Disclaimer"
import { FreshnessBadge } from "@/components/FreshnessBadge"
import { OpportunityShare } from "@/components/OpportunityShare"
import { PageHeader } from "@/components/PageHeader"
import { ScorePill } from "@/components/ScorePill"
import { StatCard } from "@/components/StatCard"
import { useDashboard, useRefreshData } from "@/hooks/queries"
import { ApiError } from "@/lib/api"
import { formatDate, formatDateTime, formatEur, formatPct } from "@/lib/format"
import { hasFailed } from "@/lib/freshness"
import { toneOf } from "@/lib/tone"
import type { Dashboard as DashboardData, PortfolioSummary, Signal, SourceStatus } from "@/lib/types"
import { cn } from "@/lib/utils"
import { GettingStarted } from "@/components/GettingStarted"
import { WhatToDoNow } from "@/components/WhatToDoNow"
import { Term } from "@/components/Term"
import type { TermKey } from "@/lib/glossary"

const TOP_IDEAS = 5

// Recharts is heavy; load it with the chart so the app shell stays small.
const AllocationChart = lazy(() =>
  import("@/components/AllocationChart").then((m) => ({ default: m.AllocationChart })))

function Panel({ id, title, term, aside, children, className }: {
  id: string; title: string; term?: TermKey; aside?: ReactNode; children: ReactNode; className?: string
}) {
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4 sm:p-5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={id} className="text-lg font-semibold">{term ? <Term k={term}>{title}</Term> : title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** First reason the detector gave, as one line. */
function reasonOf(s: Signal): string | null {
  const reasons = s.payload.reasons
  return Array.isArray(reasons) && typeof reasons[0] === "string" ? reasons[0] : null
}

function IdeaRow({ signal }: { signal: Signal }) {
  const reason = reasonOf(signal)
  const to = signal.instrument ? `/instrument/${signal.instrument.id}` : "/ideas"
  return (
    <li>
      <Link to={to} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-accent/50">
        <ScorePill score={signal.score} className="mt-0.5" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {signal.instrument?.symbol ?? "Portfolio"}{" "}
            <span className="font-normal text-muted-foreground">{signal.label}</span>
          </span>
          {reason && <span className="mt-0.5 line-clamp-2 text-[0.8125rem] text-muted-foreground sm:line-clamp-1">{reason}</span>}
        </span>
        <span className="mt-0.5 shrink-0 text-xs text-muted-foreground tabular">{formatDate(signal.date)}</span>
      </Link>
    </li>
  )
}

function SourceRow({ source }: { source: SourceStatus }) {
  const failed = hasFailed(source)
  return (
    <li data-failed={failed} className="flex flex-col gap-0.5 py-2.5 text-sm">
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-medium capitalize">{source.source}</span>
        <span className="text-xs text-muted-foreground tabular">
          {source.last_success ? `Updated ${formatDateTime(source.last_success)}` : "Never updated"}
        </span>
      </span>
      {failed && (
        <span className="text-[0.8125rem] text-warn">
          Failed {formatDateTime(source.last_failure)}{source.last_error ? `: ${source.last_error}` : ""}
        </span>
      )}
    </li>
  )
}

function LoadError({ message, hasData, onRetry }: { message: string; hasData: boolean; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
      <p>
        <span className="font-medium text-warn">Couldn't load the dashboard: {message}.</span>{" "}
        {hasData
          ? "Showing the figures from the last successful load."
          : "Portfolio figures, ideas and data freshness appear once it loads."}
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>Retry</Button>
    </div>
  )
}

function Placeholder({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-lg border bg-card motion-reduce:animate-none", className)} />
}

function PortfolioStats({ portfolio: p }: { portfolio: PortfolioSummary }) {
  const returnPct = p.cost_eur ? (p.unrealised_eur / p.cost_eur) * 100 : null
  return (
    <>
    {p.notes && p.notes.length > 0 && (
      <ul aria-label="Portfolio warnings" className="flex flex-col gap-1 rounded-lg border border-warn/50 bg-warn/10 px-4 py-2.5 text-[0.8125rem] text-warn">
        {p.notes.map((n) => <li key={n}>{n}</li>)}
      </ul>
    )}
    <div className="grid gap-3 sm:grid-cols-3">
      <StatCard primary label="Portfolio value" value={formatEur(p.value_eur)} hint="Core and opportunity" />
      <StatCard label="Invested" term="invested" value={formatEur(p.cost_eur)} hint="Cost of open positions" />
      <StatCard
        label="Unrealised"
        term="unrealised"
        value={formatEur(p.unrealised_eur, { signed: true })}
        delta={returnPct === null ? undefined : formatPct(returnPct, { signed: true })}
        tone={toneOf(p.unrealised_eur)}
        hint="before tax"
      />
    </div>
    </>
  )
}

function RefreshButton() {
  const refresh = useRefreshData()
  const busy = refresh.error instanceof ApiError && refresh.error.status === 409
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Button size="sm" variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
        Refresh data now
      </Button>
      {refresh.isSuccess && (
        <p role="status" className="text-[0.8125rem] text-muted-foreground">
          Refresh started. Prices and ideas update in a few minutes; reload the page to see them.
        </p>
      )}
      {refresh.isError && (
        <p role="alert" className="text-[0.8125rem] text-warn">
          {busy ? "A refresh is already running. Give it a few minutes." : `Couldn't start a refresh: ${refresh.error.message}`}
        </p>
      )}
    </div>
  )
}

/** Allocation, opportunity share, top ideas and sources: everything that comes from GET /dashboard. */
function DashboardPanels({ data }: { data: DashboardData }) {
  const p = data.portfolio
  const ideas = data.top_ideas.slice(0, TOP_IDEAS)
  return (
    <>
      <div className="flex min-w-0 flex-col gap-4 lg:col-span-5">
        <Panel id="allocation" title="Allocation" term="allocation">
          <Suspense fallback={<div className="h-42" aria-hidden />}>
            <AllocationChart allocation={p.allocation} />
          </Suspense>
        </Panel>
        <Panel id="opportunity" title="Opportunity share" term="opportunity_share">
          <OpportunityShare pct={p.opportunity_pct} capPct={p.opportunity_cap_pct} exceeded={p.cap_exceeded} />
        </Panel>
      </div>

      <Panel id="top-ideas" title="Top ideas" className="lg:col-span-7"
             aside={<Link to="/ideas" className="text-sm text-brass hover:underline">All ideas</Link>}>
        {ideas.length === 0 ? (
          <p className="text-sm text-muted-foreground">No new ideas. Nothing needs your attention today.</p>
        ) : (
          <ul aria-label="Top ideas" className="-mx-4 divide-y border-y sm:-mx-5">
            {ideas.map((s) => <IdeaRow key={s.id} signal={s} />)}
          </ul>
        )}
        <Disclaimer />
      </Panel>

      <Panel id="sources" title="Data sources" className="lg:col-span-5">
        <FreshnessBadge dataAsOf={data.data_as_of} sources={data.sources} className="self-start" />
        {data.sources.length === 0 ? (
          <p className="text-sm text-muted-foreground">No data refresh has run yet. Prices appear after the first one.</p>
        ) : (
          <ul aria-label="Sources" className="divide-y">
            {data.sources.map((s) => <SourceRow key={s.source} source={s} />)}
          </ul>
        )}
        <RefreshButton />
      </Panel>
    </>
  )
}

export default function Dashboard() {
  const dashboard = useDashboard()
  const { data } = dashboard

  return (
    <>
      <PageHeader title="Dashboard" description="Your plan at a glance: what you hold, and what deserves a look." />

      <GettingStarted />
      <WhatToDoNow />

      {dashboard.isError && (
        <LoadError message={dashboard.error.message} hasData={!!data} onRetry={() => void dashboard.refetch()} />
      )}

      {dashboard.isPending && (
        <div aria-busy="true" className="grid gap-3 sm:grid-cols-3">
          <span className="sr-only">Loading your portfolio…</span>
          <Placeholder className="h-34" />
          <Placeholder className="h-34" />
          <Placeholder className="h-34" />
        </div>
      )}
      {data && <PortfolioStats portfolio={data.portfolio} />}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-12">
        <DepositPlanner className="lg:col-span-7" />
        {dashboard.isPending && <Placeholder className="h-80 lg:col-span-5" />}
        {data && <DashboardPanels data={data} />}
      </div>
    </>
  )
}
