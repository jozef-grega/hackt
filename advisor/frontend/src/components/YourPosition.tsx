import { type ReactNode, useState } from "react"
import { Plus } from "lucide-react"
import { Lots } from "@/components/HoldingsTable"
import { Term } from "@/components/Term"
import { TradeForm } from "@/components/TradeForm"
import { TradeList } from "@/components/TradeList"
import { ValueHistoryChart } from "@/components/ValueHistoryChart"
import { Button } from "@/components/ui/button"
import { useNow } from "@/hooks/useNow"
import { usePortfolio, useTrades } from "@/hooks/queries"
import { formatDate, formatEur, formatNumber, formatPct, formatQty } from "@/lib/format"
import { averageBuyPrice } from "@/lib/position"
import { toneOf } from "@/lib/tone"
import type { InstrumentDetail } from "@/lib/types"
import { cn } from "@/lib/utils"

const TONE = { gain: "text-gain", loss: "text-loss", neutral: "" } as const

function Figure({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("text-base font-semibold tabular", className)}>{children}</dd>
    </div>
  )
}

/**
 * Your own investment in this instrument: what you hold and paid, what it's worth and has earned, its
 * value over time, lots and trades. Shown only once you've recorded a trade in it.
 */
export function YourPosition({ inst }: { inst: InstrumentDetail }) {
  const now = useNow()
  const portfolio = usePortfolio()
  const trades = useTrades({ instrument_id: inst.id })
  const [adding, setAdding] = useState(false)
  const list = trades.data ?? []
  const holding = portfolio.data?.find((h) => h.instrument.id === inst.id)
  const record = (
    <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus aria-hidden />Record a trade</Button>
  )
  const form = <TradeForm open={adding} onOpenChange={setAdding} initial={{ instrument_id: inst.id }} />

  if (trades.isPending || portfolio.isPending) return null
  if (list.length === 0) {
    return (
      <section aria-label="Your position" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-3 text-sm sm:px-5">
        <span className="text-muted-foreground">You haven't recorded any trades in {inst.symbol}. Bought it on XTB? Record it to follow how it's going.</span>
        {record}
        {form}
      </section>
    )
  }

  const avg = holding ? averageBuyPrice(holding, list) : null
  const gainPct = holding?.unrealised_eur != null && holding.cost_eur ? holding.unrealised_eur / holding.cost_eur : null

  return (
    <section aria-labelledby="your-position" className="flex min-w-0 flex-col gap-5 rounded-lg border border-brass/30 bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="your-position" className="text-lg font-semibold">Your position</h2>
        {record}
      </div>

      {holding ? (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
          <Figure label="Units">{formatQty(holding.qty)}</Figure>
          <Figure label="Average buy price">{avg === null ? "—" : `${formatNumber(avg)} ${inst.currency}`}</Figure>
          <Figure label={<Term k="invested">You paid</Term>}>{formatEur(holding.cost_eur)}</Figure>
          <Figure label="Worth now">{formatEur(holding.value_eur)}</Figure>
          <Figure label={<Term k="unrealised">Gain</Term>} className={TONE[toneOf(holding.unrealised_eur)]}>
            {formatEur(holding.unrealised_eur, { signed: true })}
            {gainPct !== null && <span className="ml-1.5 text-sm font-medium">{formatPct(gainPct, { fraction: true, signed: true })}</span>}
          </Figure>
          <Figure label={<Term k="tax_free">Next tax-free</Term>}>
            {holding.next_tax_free_date ? formatDate(holding.next_tax_free_date) : <span className="text-gain">All lots</span>}
          </Figure>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">You've sold everything you bought. Your trades and what you made are below.</p>
      )}
      {holding?.notes?.map((n) => <p key={n} className="-mt-2 text-xs text-warn first-letter:uppercase">{n}</p>)}

      <ValueHistoryChart instrumentId={inst.id} realised figures={!holding} />

      {holding && holding.lots.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-semibold">Your <Term k="lot">lots</Term></h3>
          <Lots holding={holding} now={now} />
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold">Your trades</h3>
        <TradeList trades={list} />
      </div>
      {form}
    </section>
  )
}
