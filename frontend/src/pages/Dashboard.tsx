import { Link } from "react-router"
import { PageHeader } from "@/components/PageHeader"
import { ScorePill } from "@/components/ScorePill"
import { StatCard } from "@/components/StatCard"
import { useDashboard } from "@/hooks/queries"
import { formatDate, formatEur, formatPct } from "@/lib/format"
import { toneOf } from "@/lib/tone"

// Placeholder: Task 16 builds the full dashboard (allocation, deposit planner, sources).
export default function Dashboard() {
  const { data } = useDashboard()
  const p = data?.portfolio
  const returnPct = p && p.cost_eur ? (p.unrealised_eur / p.cost_eur) * 100 : null

  return (
    <>
      <PageHeader title="Dashboard" description="Your plan at a glance: what you hold, and what deserves a look." />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard primary label="Portfolio value" value={formatEur(p?.value_eur)} hint="Core and opportunity" />
        <StatCard label="Invested" value={formatEur(p?.cost_eur)} />
        <StatCard
          label="Unrealised"
          value={formatEur(p?.unrealised_eur, { signed: true })}
          delta={returnPct === null ? undefined : formatPct(returnPct, { signed: true })}
          tone={toneOf(p?.unrealised_eur)}
          hint="before tax"
        />
      </div>
      <section aria-labelledby="top-ideas" className="flex flex-col gap-3">
        <h2 id="top-ideas" className="text-lg font-semibold">Top ideas</h2>
        {data && data.top_ideas.length === 0 && (
          <p className="text-sm text-muted-foreground">No new ideas. Nothing needs your attention today.</p>
        )}
        {!!data?.top_ideas.length && (
          <ul className="divide-y rounded-lg border bg-card">
            {data.top_ideas.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                <ScorePill score={s.score} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {s.instrument ? (
                      <Link to={`/instrument/${s.instrument.id}`} className="hover:underline">{s.instrument.symbol}</Link>
                    ) : "Portfolio"}{" "}
                    <span className="font-normal text-muted-foreground">{s.label}</span>
                  </p>
                </div>
                <span className="text-xs text-muted-foreground tabular">{formatDate(s.date)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
