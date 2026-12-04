import { useState } from "react"
import { Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { useDeleteTrade } from "@/hooks/queries"
import { FIELD_ERROR } from "@/lib/controls"
import { formatDate, formatEur, formatNumber, formatQty } from "@/lib/format"
import { bucketTagLabel } from "@/lib/labels"
import type { TradeDetail } from "@/lib/types"
import { cn } from "@/lib/utils"

function describe(t: TradeDetail): string {
  return `${t.side === "sell" ? "Sell" : "Buy"} ${formatQty(t.qty)} ${t.instrument.symbol} at ${formatNumber(t.price)} ${t.currency}`
}

/** Recorded trades, newest first, each with a confirmed delete. */
export function TradeList({ trades }: { trades: TradeDetail[] }) {
  const [deleting, setDeleting] = useState<TradeDetail | null>(null)
  const remove = useDeleteTrade()

  const close = (open: boolean) => {
    if (!open) {
      setDeleting(null)
      remove.reset()
    }
  }

  return (
    <>
      <ul aria-label="Trades" className="-mx-4 divide-y border-y sm:-mx-5">
        {trades.map((t) => (
          <li key={t.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
            <span className={cn(
              "inline-flex h-5 w-10 shrink-0 items-center justify-center rounded-sm text-[0.6875rem] font-semibold",
              t.side === "sell" ? "bg-secondary text-foreground" : "bg-brass/15 text-brass",
            )}>
              {t.side === "sell" ? "Sell" : "Buy"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                <span className="font-medium">{t.instrument.symbol}</span>{" "}
                <span className="tabular">{formatQty(t.qty)} at {formatNumber(t.price)} {t.currency}</span>
                {t.fees > 0 && <span className="text-muted-foreground tabular">, fees {formatNumber(t.fees)}</span>}
                {t.fx_fee_eur > 0 && <span className="text-muted-foreground tabular">, conversion fee {formatEur(t.fx_fee_eur)}</span>}
              </p>
              <p className="text-xs text-muted-foreground">
                <span className="tabular">{formatDate(t.date)}</span>, {bucketTagLabel(t.bucket_tag)}
                {t.target_price !== null && <>, target <span className="tabular">{formatNumber(t.target_price)}</span></>}
                {t.stop_price !== null && <>, stop <span className="tabular">{formatNumber(t.stop_price)}</span></>}
                {t.signal_event_id !== null && <>, from an idea</>}
                {t.note && <>, {t.note}</>}
              </p>
            </div>
            <Button size="icon-sm" variant="ghost" aria-label={`Delete trade: ${describe(t)} on ${formatDate(t.date)}`}
                    onClick={() => setDeleting(t)}>
              <Trash2 aria-hidden />
            </Button>
          </li>
        ))}
      </ul>

      <Dialog open={deleting !== null} onOpenChange={close}>
        <DialogContent>
          <DialogTitle>Delete this trade?</DialogTitle>
          <DialogDescription>
            {deleting && `${describe(deleting)} on ${formatDate(deleting.date)}.`} Lots, gains and the tax estimate are
            worked out again without it.
          </DialogDescription>
          {remove.isError && <p role="alert" className={FIELD_ERROR}>{remove.error.message}</p>}
          <DialogFooter>
            <DialogClose asChild><Button variant="ghost">Cancel</Button></DialogClose>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => deleting && remove.mutate(deleting.id, { onSuccess: () => close(false) })}
            >
              {remove.isPending ? "Deleting…" : "Delete trade"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
