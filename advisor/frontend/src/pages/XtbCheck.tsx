import { useState } from "react"
import { ArrowLeft, Check, X } from "lucide-react"
import { Link } from "react-router"
import { PageHeader } from "@/components/PageHeader"
import { Term } from "@/components/Term"
import { Button } from "@/components/ui/button"
import { useAnswerXtbCheck, useXtbCheck } from "@/hooks/queries"
import type { XtbCheckRow } from "@/lib/types"

/** The symbol without its exchange suffix (VWCE.DE → VWCE), which is how XTB's search finds most of them. */
const bare = (symbol: string) => symbol.split(".")[0]

function Row({ row }: { row: XtbCheckRow }) {
  const answer = useAnswerXtbCheck()
  const pick = (available: boolean) => answer.mutate({ id: row.id, available })
  const yes = row.checked && row.xtb_available
  const no = row.checked && !row.xtb_available
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
      <div className="min-w-0 flex-1 basis-64">
        <p className="truncate text-sm font-medium">
          <Link to={`/instrument/${row.id}`} className="hover:underline">{row.name}</Link>
        </p>
        <p className="text-xs text-muted-foreground">
          Search XTB for <span className="font-medium text-foreground/85 select-all">{bare(row.symbol)}</span>
          {" · "}{row.symbol}{row.exchange && `, ${row.exchange}`}, {row.currency} · {row.type === "etf" ? "ETF" : "Stock"}
        </p>
      </div>
      <div role="group" aria-label={`Is ${row.symbol} on XTB?`} className="flex shrink-0 gap-1.5">
        <Button size="sm" variant={yes ? "default" : "outline"} aria-pressed={yes} disabled={answer.isPending}
                onClick={() => pick(true)}>
          <Check aria-hidden />On XTB
        </Button>
        <Button size="sm" variant={no ? "secondary" : "outline"} aria-pressed={no} disabled={answer.isPending}
                onClick={() => pick(false)}>
          <X aria-hidden />Not on XTB
        </Button>
      </div>
      {answer.isError && <p role="alert" className="w-full text-xs text-destructive">{answer.error.message}</p>}
    </li>
  )
}

/** Go through the instruments once and say which ones XTB offers you; only those are ever suggested. */
export default function XtbCheck() {
  const list = useXtbCheck()
  const [all, setAll] = useState(false)
  const rows = list.data ?? []
  const checked = rows.filter((r) => r.checked).length
  // Answered rows leave the list as you go; "Show all" brings them back to change an answer.
  const shown = all ? rows : rows.filter((r) => !r.checked)

  return (
    <>
      <div className="flex flex-col gap-4">
        <Link to="/" className="inline-flex items-center gap-1.5 self-start text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />Dashboard
        </Link>
        <PageHeader
          title="Check what's on XTB"
          description={<>Open XTB next to this page and search for each one. The same fund can trade on several
            exchanges, so match the exchange and currency where you can; another listing of the same fund (same name,
            same <Term k="ucits">UCITS</Term> fund) is fine too. You can change an answer any time on the instrument's page.</>}
        />
      </div>

      {list.isPending ? (
        <div aria-busy="true" className="h-96 animate-pulse rounded-lg border bg-card motion-reduce:animate-none" />
      ) : list.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/50 bg-warn/10 px-4 py-3 text-sm">
          <span className="text-warn">Couldn't load the list: {list.error.message}.</span>
          <Button size="sm" variant="outline" onClick={() => void list.refetch()}>Retry</Button>
        </div>
      ) : (
        <section aria-label="Instruments to check" className="overflow-hidden rounded-lg border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <p className="text-sm font-medium tabular" aria-live="polite">{checked} of {rows.length} checked</p>
              <span aria-hidden className="h-1.5 max-w-48 flex-1 overflow-hidden rounded-full bg-secondary">
                <span className="block h-full rounded-full bg-brass" style={{ width: `${rows.length ? (checked / rows.length) * 100 : 0}%` }} />
              </span>
            </div>
            <Button size="sm" variant="ghost" aria-pressed={all} onClick={() => setAll((a) => !a)}>
              {all ? "Show only the ones left" : "Show all, to change an answer"}
            </Button>
          </div>
          {shown.length === 0 ? (
            <div className="flex flex-col items-start gap-3 px-4 py-6 sm:px-5">
              <p className="text-sm">All done. Only the instruments you confirmed are suggested from now on.</p>
              <Button asChild size="sm"><Link to="/">Back to the Dashboard</Link></Button>
            </div>
          ) : (
            <ul className="divide-y">{shown.map((r) => <Row key={r.id} row={r} />)}</ul>
          )}
        </section>
      )}
    </>
  )
}
