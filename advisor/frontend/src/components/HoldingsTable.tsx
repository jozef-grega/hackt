import { Fragment, useState } from "react"
import { ChevronRight } from "lucide-react"
import { Link } from "react-router"
import { daysUntil, formatDate, formatEur, formatQty, taxFreeText } from "@/lib/format"
import { bucketTagLabel } from "@/lib/labels"
import { toneOf } from "@/lib/tone"
import type { Holding } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Term } from "@/components/Term"

const TONE = { gain: "text-gain", loss: "text-loss", neutral: "" } as const

/** One holding's open lots, oldest first, with gain and tax-free date each. */
export function Lots({ holding, now }: { holding: Holding; now: Date }) {
  const unit = holding.value_eur !== null && holding.qty > 0 ? holding.value_eur / holding.qty : null
  return (
    <table className="w-full text-[0.8125rem]">
      <caption className="sr-only">Lots of {holding.instrument.symbol}, oldest first</caption>
      <thead className="text-xs text-muted-foreground">
        <tr>
          <th scope="col" className="py-1.5 pr-3 text-left font-normal">Bought</th>
          <th scope="col" className="py-1.5 pr-3 text-right font-normal">Quantity</th>
          <th scope="col" className="hidden py-1.5 pr-3 text-right font-normal sm:table-cell">Cost per unit</th>
          <th scope="col" className="py-1.5 pr-3 text-right font-normal">Gain</th>
          <th scope="col" className="py-1.5 text-left font-normal">Tax</th>
        </tr>
      </thead>
      <tbody>
        {holding.lots.map((lot, i) => {
          const gain = unit === null || lot.cost_per_unit_eur === null ? null : lot.qty_open * (unit - lot.cost_per_unit_eur)
          const free = daysUntil(lot.tax_free_date, now) <= 0
          return (
            <tr key={`${lot.trade_id ?? "x"}-${i}`} className="border-t border-border/60">
              <td className="py-1.5 pr-3 whitespace-nowrap tabular">
                {formatDate(lot.buy_date)}
                {holding.bucket_tag === "mixed" && <span className="ml-1.5 text-xs text-muted-foreground">{bucketTagLabel(lot.bucket_tag)}</span>}
              </td>
              <td className="py-1.5 pr-3 text-right tabular">{formatQty(lot.qty_open)}</td>
              <td className="hidden py-1.5 pr-3 text-right tabular sm:table-cell">{formatEur(lot.cost_per_unit_eur)}</td>
              <td className={cn("py-1.5 pr-3 text-right tabular", TONE[toneOf(gain)])}>{formatEur(gain, { signed: true })}</td>
              <td className={cn("py-1.5", free ? "text-gain" : "text-muted-foreground")}>{taxFreeText(lot.tax_free_date, now)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** Holdings with their FIFO lots on demand. */
export function HoldingsTable({ holdings, now }: { holdings: Holding[]; now: Date }) {
  const [open, setOpen] = useState<Set<number>>(new Set())
  const toggle = (id: number) => setOpen((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  return (
    <div className="-mx-4 overflow-x-auto sm:-mx-5">
      <table className="w-full min-w-0 text-sm">
        <caption className="sr-only">Holdings</caption>
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className="py-2 pr-3 pl-4 text-left font-normal sm:pl-5">Instrument</th>
            <th scope="col" className="hidden py-2 pr-3 text-right font-normal md:table-cell">Quantity</th>
            <th scope="col" className="hidden py-2 pr-3 text-right font-normal md:table-cell"><Term k="invested">Cost</Term></th>
            <th scope="col" className="py-2 pr-3 text-right font-normal">Value</th>
            <th scope="col" className="py-2 pr-4 text-right font-normal sm:pr-3"><Term k="unrealised">Unrealised</Term></th>
            <th scope="col" className="hidden py-2 pr-5 pl-4 text-left font-normal sm:table-cell"><Term k="tax_free">Next tax-free</Term></th>
          </tr>
        </thead>
        <tbody>
          {holdings.map((h) => {
            const id = h.instrument.id
            const expanded = open.has(id)
            const lotsId = `lots-${id}`
            return (
              <Fragment key={id}>
                <tr className={cn("border-b align-top", expanded && "border-b-0 bg-muted/25")}>
                  <td className="py-2.5 pr-3 pl-2 sm:pl-3">
                    <div className="flex items-start gap-1">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={lotsId}
                        aria-label={`${expanded ? "Hide" : "Show"} lots of ${h.instrument.symbol}`}
                        onClick={() => toggle(id)}
                        className="mt-px rounded-sm p-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        <ChevronRight aria-hidden className={cn("size-4 transition-transform motion-reduce:transition-none", expanded && "rotate-90")} />
                      </button>
                      <div className="min-w-0">
                        <Link to={`/instrument/${id}`} className="font-medium hover:underline">{h.instrument.symbol}</Link>
                        <p className="max-w-56 truncate text-xs text-muted-foreground">
                          {h.bucket_tag === "mixed" ? "Core and opportunity" : bucketTagLabel(h.bucket_tag)}
                          <span className="md:hidden">, {formatQty(h.qty)} units</span>
                        </p>
                        {h.notes?.map((n) => <p key={n} className="max-w-56 text-xs text-warn first-letter:uppercase">{n}</p>)}
                        <p className={cn("text-xs sm:hidden", h.next_tax_free_date ? "text-muted-foreground" : "text-gain")}>
                          {h.next_tax_free_date ? taxFreeText(h.next_tax_free_date, now) : "All lots tax-free"}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="hidden py-2.5 pr-3 text-right tabular md:table-cell">{formatQty(h.qty)}</td>
                  <td className="hidden py-2.5 pr-3 text-right tabular md:table-cell">{formatEur(h.cost_eur)}</td>
                  <td className="py-2.5 pr-3 text-right tabular">{formatEur(h.value_eur)}</td>
                  <td className={cn("py-2.5 pr-4 text-right tabular sm:pr-3", TONE[toneOf(h.unrealised_eur)])}>
                    {formatEur(h.unrealised_eur, { signed: true })}
                  </td>
                  <td className="hidden py-2.5 pr-5 pl-4 text-[0.8125rem] sm:table-cell">
                    {h.next_tax_free_date
                      ? taxFreeText(h.next_tax_free_date, now)
                      : <span className="text-gain">All lots tax-free</span>}
                  </td>
                </tr>
                {expanded && (
                  <tr id={lotsId} className="border-b bg-muted/25">
                    <td colSpan={6} className="px-4 pt-0 pb-3 sm:pl-12">
                      <Lots holding={h} now={now} />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
