import { type ReactNode, useState } from "react"
import { Plus } from "lucide-react"
import { HoldingsTable } from "@/components/HoldingsTable"
import { PageHeader } from "@/components/PageHeader"
import { StatCard } from "@/components/StatCard"
import { TradeForm } from "@/components/TradeForm"
import { ValueHistoryChart } from "@/components/ValueHistoryChart"
import { TradeList } from "@/components/TradeList"
import { Button } from "@/components/ui/button"
import { usePortfolio, useSettings, useTax, useTrades } from "@/hooks/queries"
import { useNow } from "@/hooks/useNow"
import { INPUT } from "@/lib/controls"
import { formatEur, formatPct } from "@/lib/format"
import { toneOf } from "@/lib/tone"
import type { Settings } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Term, TermHint } from "@/components/Term"
import type { TermKey } from "@/lib/glossary"

function Panel({ id, title, term, aside, children }: { id: string; title: string; term?: TermKey; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id={id} className="text-lg font-semibold">{term ? <Term k={term}>{title}</Term> : title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

function LoadError({ what, message, retry }: { what: string; message: string; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn/50 bg-warn/10 px-3 py-2.5 text-sm">
      <span className="text-warn">Couldn't load {what}: {message}.</span>
      <Button size="sm" variant="outline" onClick={retry}>Retry</Button>
    </div>
  )
}

const Pulse = ({ className }: { className: string }) =>
  <div aria-hidden className={cn("animate-pulse rounded-md bg-muted/40 motion-reduce:animate-none", className)} />

function YearSelect({ id, label, value, years, onChange, allowAll }: {
  id: string; label: string; value: number | null; years: number[]; onChange: (y: number | null) => void; allowAll?: boolean
}) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
      {label}
      <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
              className={cn(INPUT, "h-8 w-auto text-foreground")}>
        {allowAll && <option value="">All years</option>}
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </label>
  )
}

function TaxRules({ s }: { s: Settings }) {
  return (
    <p className="max-w-prose text-xs leading-relaxed text-muted-foreground">
      Gains on lots held over a year are exempt up to <Term k="long_term_cap">{formatEur(s.tax_long_term_exemption_cap_eur)} a year</Term>. Other gains
      above <Term k="short_term_exemption">{formatEur(s.tax_short_term_exemption_eur)} a year</Term> are taxed at {formatPct(s.tax_rate_low * 100, { digits: 0 })},
      and {formatPct(s.tax_rate_high * 100, { digits: 0 })} above <Term k="tax_threshold">{formatEur(s.tax_threshold_eur)} of income</Term>
      {s.tax_health_levy_enabled && <>, plus a {formatPct(s.tax_health_levy_rate * 100, { digits: 0 })} <Term k="health_levy">health insurance levy</Term></>}.
      Change these in Settings.
    </p>
  )
}

export default function Portfolio() {
  const now = useNow()
  const thisYear = now.getFullYear()
  const [taxYear, setTaxYear] = useState(thisYear)
  const [tradeYear, setTradeYear] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const portfolio = usePortfolio()
  const allTrades = useTrades()
  const trades = useTrades(tradeYear === null ? {} : { year: tradeYear })
  const tax = useTax(taxYear)
  const settings = useSettings()

  const firstYear = allTrades.data?.reduce((y, t) => Math.min(y, Number(t.date.slice(0, 4))), thisYear) ?? thisYear
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i)

  const holdings = portfolio.data ?? []
  const valued = holdings.filter((h) => h.value_eur !== null && h.cost_eur !== null)
  const value = valued.reduce((s, h) => s + (h.value_eur ?? 0), 0)
  const cost = valued.reduce((s, h) => s + (h.cost_eur ?? 0), 0)
  const unpriced = valued.length < holdings.length
  const unrealised = holdings.reduce((s, h) => s + (h.unrealised_eur ?? 0), 0)
  const yearTax = useTax(thisYear)
  const realised = yearTax.data ? yearTax.data.short_term_gains_eur + yearTax.data.long_term_gains_eur : null

  return (
    <>
      <PageHeader
        title="Portfolio and tax"
        description="Holdings, lots, tax-free dates and this year's estimated tax. Everything is in EUR at the day's exchange rate."
        actions={<Button onClick={() => setAdding(true)}><Plus aria-hidden />Record a trade</Button>}
      />

      {portfolio.isError ? (
        <LoadError what="your holdings" message={portfolio.error.message} retry={() => void portfolio.refetch()} />
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {portfolio.data ? (
            <>
              <StatCard primary label="Value" value={formatEur(value)} className="col-span-2 lg:col-span-1"
                        hint={unpriced ? "Some holdings have no price yet" : `Cost ${formatEur(cost)}`} />
              <StatCard label="Unrealised" term="unrealised" value={formatEur(unrealised, { signed: true })} tone={toneOf(unrealised)}
                        delta={cost > 0 ? formatPct((unrealised / cost) * 100, { signed: true }) : undefined} />
              <StatCard label={`Realised in ${thisYear}`} term="realised" value={formatEur(realised, { signed: true })} tone={toneOf(realised)}
                        hint="From sells" />
              <StatCard label={`Estimated tax, ${thisYear}`} value={formatEur(yearTax.data?.estimated_tax_eur)}
                        hint="Estimate" className="col-span-2 lg:col-span-1" />
            </>
          ) : (
            [0, 1, 2, 3].map((i) => <Pulse key={i} className={cn("h-24", i === 0 && "col-span-2 lg:col-span-1")} />)
          )}
        </div>
      )}

      <Panel id="value-history" title="Value over time">
        <ValueHistoryChart realised />
      </Panel>

      <Panel id="holdings" title="Holdings"
             aside={<span className="text-xs text-muted-foreground">Each <Term k="lot">lot</Term> is <Term k="tax_free">tax-free</Term> after one year</span>}>
        {portfolio.isPending ? (
          <Pulse className="h-32" />
        ) : portfolio.isError ? (
          <p className="text-sm text-muted-foreground">Holdings appear once they load.</p>
        ) : holdings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No holdings yet. Record your XTB buys with "Record a trade", or from an idea with "I bought this".
          </p>
        ) : (
          <HoldingsTable holdings={holdings} now={now} />
        )}
      </Panel>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel id="tax" title="Tax"
               aside={<YearSelect id="tax-year" label="Year" value={taxYear} years={years} onChange={(y) => setTaxYear(y ?? thisYear)} />}>
          <p className="self-start rounded-sm border border-dashed px-2 py-0.5 text-xs font-medium text-muted-foreground">
            Estimate — verify with a tax advisor
          </p>
          {tax.isPending ? (
            <Pulse className="h-28" />
          ) : tax.isError ? (
            <LoadError what="the tax estimate" message={tax.error.message} retry={() => void tax.refetch()} />
          ) : (
            <dl className="divide-y text-sm">
              <div className="flex items-baseline justify-between gap-4 pb-2">
                <dt className="text-muted-foreground">Gains on <Term k="lot">lots</Term> held up to a year</dt>
                <dd className={cn("tabular", { gain: "text-gain", loss: "text-loss", neutral: "" }[toneOf(tax.data.short_term_gains_eur)])}>
                  {formatEur(tax.data.short_term_gains_eur, { signed: true })}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-muted-foreground">Gains on <Term k="lot">lots</Term> held over a year <TermHint k="tax_free" /></dt>
                <dd className={cn("tabular", { gain: "text-gain", loss: "text-loss", neutral: "" }[toneOf(tax.data.long_term_gains_eur)])}>
                  {formatEur(tax.data.long_term_gains_eur, { signed: true })}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 pt-2.5">
                <dt className="font-medium">Estimated tax for {tax.data.year}</dt>
                <dd className="font-display text-2xl font-semibold tabular">{formatEur(tax.data.estimated_tax_eur)}</dd>
              </div>
            </dl>
          )}
          {settings.data && <TaxRules s={settings.data} />}
        </Panel>

        <Panel id="trades" title="Trades"
               aside={<YearSelect id="trade-year" label="Show" value={tradeYear} years={years} onChange={setTradeYear} allowAll />}>
          {trades.isPending ? (
            <Pulse className="h-32" />
          ) : trades.isError ? (
            <LoadError what="trades" message={trades.error.message} retry={() => void trades.refetch()} />
          ) : trades.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {tradeYear === null ? "No trades recorded yet." : `No trades in ${tradeYear}.`}
            </p>
          ) : (
            <TradeList trades={trades.data} />
          )}
        </Panel>
      </div>

      <TradeForm open={adding} onOpenChange={setAdding} />
    </>
  )
}
