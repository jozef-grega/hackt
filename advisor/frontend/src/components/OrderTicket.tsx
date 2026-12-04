import { CopyButton } from "@/components/CopyButton"
import { Term } from "@/components/Term"
import { formatEur, formatNumber, formatPct, formatQty } from "@/lib/format"
import type { SuggestedOrder } from "@/lib/types"

/** The symbol without its exchange suffix (VWCE.DE → VWCE), which is how XTB's search finds most of them. */
const bare = (symbol: string) => symbol.split(".")[0]

function Level({ label, term, value, pct, tone, currency }: {
  label: string; term: "stop" | "price_target"; value: number; pct: number | null; tone: string; currency: string
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground"><Term k={term}>{label}</Term></dt>
      <dd className="text-sm font-semibold tabular">
        {formatNumber(value)} <span className="font-normal text-muted-foreground">{currency}</span>
        {pct !== null && <span className={`ml-1.5 text-xs font-medium ${tone}`}>{formatPct(pct, { signed: true, digits: 1 })}</span>}
      </dd>
    </div>
  )
}

/** What to enter on XTB for an idea, with a line to copy and the steps. */
export function OrderTicket({ order, levels = true }: {
  order: SuggestedOrder
  /** Show stop and target; off where a level strip right above already shows them. */
  levels?: boolean
}) {
  const buy = order.side === "buy"
  return (
    <section aria-label="Your order on XTB" className="flex flex-col gap-3 rounded-md border border-brass/30 bg-brass/[0.05] px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-brass uppercase">Your order on XTB</p>
          <p className="mt-0.5 font-display text-lg leading-snug font-semibold">
            {buy
              ? order.amount_eur !== null ? <>Buy {formatEur(order.amount_eur)} of {order.symbol}</> : <>Buy {order.symbol}</>
              : <>Sell {formatQty(order.units)} units of {order.symbol}</>}
          </p>
          <p className="text-[0.8125rem] text-muted-foreground tabular">
            {buy && order.units !== null ? `About ${formatNumber(order.units, 2)} units at ` : "At about "}
            {formatNumber(order.price)} {order.currency}
          </p>
        </div>
        <CopyButton text={order.text} />
      </div>

      {/* Standalone (no level strip above it): show where to put the stop and target. */}
      {levels && buy && (order.stop !== null || order.target !== null) && (
        <dl className="grid grid-cols-2 gap-3">
          {order.stop !== null && <Level label="Stop loss" term="stop" value={order.stop} pct={order.stop_pct} tone="text-loss" currency={order.currency} />}
          {order.target !== null && <Level label="Take profit" term="price_target" value={order.target} pct={order.target_pct} tone="text-gain" currency={order.currency} />}
        </dl>
      )}

      {order.note && <p className="text-[0.8125rem] text-warn">{order.note}</p>}

      <details className="text-[0.8125rem]">
        <summary className="cursor-pointer text-muted-foreground select-none hover:text-foreground">How to place it on XTB</summary>
        <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5 text-muted-foreground marker:text-brass">
          {buy ? (
            <>
              <li>In XTB, search for <span className="font-medium text-foreground select-all">{bare(order.symbol)}</span> and open it. Check it's the same listing ({order.currency}).</li>
              <li>Press Buy and enter {order.amount_eur !== null ? <>the amount, {formatEur(order.amount_eur)}</> : "the amount you choose"}, or the number of units.</li>
              {(order.stop !== null || order.target !== null) && (
                <li>
                  If XTB offers it on the order, turn on
                  {order.stop !== null && <> Stop loss at <span className="font-medium text-foreground tabular">{formatNumber(order.stop)}</span></>}
                  {order.stop !== null && order.target !== null && " and"}
                  {order.target !== null && <> Take profit at <span className="font-medium text-foreground tabular">{formatNumber(order.target)}</span></>}.
                  If not, the app watches both levels and alerts you.
                </li>
              )}
              <li>Confirm, then come back and press "I bought this" so the app tracks the position.</li>
            </>
          ) : (
            <>
              <li>In XTB, open your open positions and find <span className="font-medium text-foreground">{bare(order.symbol)}</span>.</li>
              <li>Close {formatQty(order.units)} units (your short-term lots), or sell them with a Sell order.</li>
              <li>Come back and press "I sold this" so your gains and tax stay right.</li>
            </>
          )}
        </ol>
      </details>
    </section>
  )
}
