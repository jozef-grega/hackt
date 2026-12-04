import { type FormEvent, useEffect, useRef, useState } from "react"
import { Check, ChevronRight, Copy } from "lucide-react"
import { Link } from "react-router"
import { Button } from "@/components/ui/button"
import { Disclaimer } from "@/components/Disclaimer"
import { useInstrument, usePlanDeposit } from "@/hooks/queries"
import { parseAmount } from "@/lib/amount"
import { formatDate, formatEur } from "@/lib/format"
import type { PlanLine } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Term } from "@/components/Term"

/** Plain-text order line, as pasted into notes or the XTB search box. */
function orderText(line: Pick<PlanLine, "amount_eur" | "symbol">): string {
  return `Buy ${formatEur(line.amount_eur)} of ${line.symbol}`
}

/** Name, listing and a way into the same details page as Explore's, so a plan can be checked before buying. */
function ListingLink({ instrumentId, symbol }: { instrumentId: number; symbol: string }) {
  const { data } = useInstrument(instrumentId)
  return (
    <Link to={`/instrument/${instrumentId}`}
          className="group inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
      <span className="truncate">
        {data ? <><span className="font-medium text-foreground/85 group-hover:underline">{data.name}</span>
          {` · ${data.exchange ? `${data.exchange}, ` : ""}${data.currency}`}</> : `Details of ${symbol}`}
      </span>
      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-brass" />
    </Link>
  )
}

type CopyState = "idle" | "copied" | "failed"

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<CopyState>("idle")
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy() {
    clearTimeout(timer.current)
    try {
      if (!navigator.clipboard) throw new Error("clipboard unavailable")
      await navigator.clipboard.writeText(text)
      setState("copied")
      timer.current = setTimeout(() => setState("idle"), 2000)
    } catch {
      setState("failed")
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <Button type="button" variant="outline" size="sm" onClick={() => void copy()} aria-label={`Copy "${text}"`}>
        {state === "copied" ? <Check className="text-gain" /> : <Copy />}
        <span aria-live="polite">{state === "copied" ? "Copied" : "Copy"}</span>
      </Button>
      {state === "failed" && (
        <span className="max-w-40 text-right text-xs text-loss">Couldn't copy. Select the line and copy it by hand.</span>
      )}
    </div>
  )
}

function OrderLine({ line }: { line: PlanLine }) {
  const text = orderText(line)
  return (
    <li className="flex items-start gap-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="font-display text-lg font-semibold tabular tracking-tight select-all">{text}</p>
        <ListingLink instrumentId={line.instrument_id} symbol={line.symbol} />
        <p className="mt-1 text-[0.8125rem] leading-snug text-muted-foreground">{line.reason}</p>
      </div>
      <CopyButton text={text} />
    </li>
  )
}

/** "I have €X to invest": turns a deposit into buy orders that pull the buckets back toward target. */
export function DepositPlanner({ className }: { className?: string }) {
  const [raw, setRaw] = useState("")
  const [inputError, setInputError] = useState<string | null>(null)
  const plan = usePlanDeposit()

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    const amount = parseAmount(raw)
    if (amount === null) {
      setInputError("Enter an amount in EUR, such as 1 000 or 250,50.")
      plan.reset()
      return
    }
    if (amount <= 0) {
      setInputError("Enter an amount in EUR, more than 0.")
      plan.reset()
      return
    }
    setInputError(null)
    plan.mutate(Math.round(amount * 100) / 100)
  }

  const error = inputError ?? (plan.isError ? plan.error.message : null)
  const result = plan.isSuccess ? plan.data : null
  const total = result ? Math.round(result.lines.reduce((s, l) => s + l.amount_eur, 0) * 100) / 100 : 0

  return (
    <section aria-labelledby="deposit-planner"
             className={cn("flex min-w-0 flex-col gap-5 rounded-lg border border-brass/30 bg-card p-4 sm:p-5", className)}>
      <div>
        <h2 id="deposit-planner" className="text-lg font-semibold">Plan a deposit</h2>
        <p className="mt-1 text-sm text-muted-foreground">How much are you putting in? The plan buys what is furthest below target.</p>
      </div>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-2">
        <label htmlFor="deposit-amount" className="text-[0.8125rem] font-medium text-muted-foreground">Amount to invest</label>
        <div className="flex flex-wrap gap-2">
          <div className={cn(
            "flex h-12 min-w-0 flex-1 basis-48 items-center rounded-md border bg-background pr-3 focus-within:border-ring",
            error && "border-loss",
          )}>
            <input
              id="deposit-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="500"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "deposit-error" : undefined}
              className="h-full min-w-0 flex-1 bg-transparent px-3 font-display text-2xl font-semibold tabular outline-none placeholder:text-muted-foreground/50"
            />
            <span aria-hidden className="font-display text-xl text-muted-foreground">€</span>
          </div>
          <Button type="submit" size="lg" className="h-12 px-5" disabled={plan.isPending}>
            {plan.isPending ? "Planning…" : "Plan deposit"}
          </Button>
        </div>
        {error && <p id="deposit-error" role="alert" className="text-sm text-loss">{error}</p>}
      </form>

      {!result && (
        <div className="flex flex-col gap-1.5 border-l-2 border-border pl-3 text-sm text-muted-foreground">
          <p>
            Your first deposit, with nothing invested yet, is split by your target <Term k="allocation">allocation</Term>. After that, each
            deposit goes mostly to the <Term k="bucket">buckets</Term> that have fallen furthest below target.
          </p>
          <p>Amounts under your <Term k="min_order">minimum order size</Term> are folded into a larger order, so every line is worth placing.</p>
        </div>
      )}

      {result && (
        <div className="flex flex-col gap-3">
          {result.lines.length > 0 ? (
            <>
              <ul aria-label="Buy orders" className="divide-y border-y">
                {result.lines.map((line) => <OrderLine key={`${line.bucket_key}-${line.instrument_id}`} line={line} />)}
              </ul>
              <p className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-muted-foreground">Prices as of {formatDate(result.as_of)}</span>
                <span className="flex items-baseline gap-2">
                  <span className="text-muted-foreground">Total</span>
                  <output aria-label="Total" className="font-display text-lg font-semibold tabular">{formatEur(total)}</output>
                </span>
              </p>
            </>
          ) : (
            <p className="text-sm">Nothing to buy. Check that your buckets have instruments available on XTB in Settings.</p>
          )}
          {result.notes.length > 0 && (
            <ul aria-label="Notes" className="flex flex-col gap-1 text-[0.8125rem] text-muted-foreground">
              {result.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          )}
        </div>
      )}

      <Disclaimer />
    </section>
  )
}
