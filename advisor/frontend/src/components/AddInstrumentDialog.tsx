import { type FormEvent, useState } from "react"
import { ArrowRight, Loader2, Plus, Search } from "lucide-react"
import { useNavigate } from "react-router"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { TermHint } from "@/components/Term"
import { useAddInstrument, useSymbolSearch } from "@/hooks/queries"
import { useDebounced } from "@/hooks/useDebounced"
import type { SearchResult } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Start of the backend's 422 detail when it needs the listing currency from the user. */
const CURRENCY_REQUIRED = /^currency could not be determined/i

const INPUT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive"

/** EU retail investors can't buy US-listed funds; they need the UCITS version listed in Europe. */
const isUsFund = (r: SearchResult) => r.type === "etf" && r.listing === "us"

function ResultRow({ result, busy, disabled, onPick }: {
  result: SearchResult; busy: boolean; disabled: boolean; onPick: () => void
}) {
  const known = result.instrument_id !== null
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        disabled={disabled}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none disabled:opacity-60"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{result.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            <span className="font-medium text-foreground/80">{result.symbol}</span>
            {result.exchange && ` · ${result.exchange}`} · {result.type === "etf" ? "ETF" : "Stock"}
          </span>
          {isUsFund(result) && (
            <span className="mt-0.5 block text-xs text-warn">US fund: EU investors usually can't buy it. Look for its UCITS version.</span>
          )}
        </span>
        <span className="shrink-0 text-xs font-medium text-brass">
          {busy ? <Loader2 aria-label="Adding" className="size-4 animate-spin motion-reduce:animate-none" />
            : known ? <span className="inline-flex items-center gap-1">Open<ArrowRight aria-hidden className="size-3.5" /></span>
            : <span className="inline-flex items-center gap-1"><Plus aria-hidden className="size-3.5" />Add</span>}
        </span>
      </button>
    </li>
  )
}

/**
 * Find any company or ETF on Yahoo Finance by name or ticker and add it to the app; it starts as not
 * available on XTB until checked. Someone who knows the exact Yahoo symbol can still type it.
 */
export function AddInstrumentDialog() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [symbol, setSymbol] = useState("")
  const [currency, setCurrency] = useState("")
  const [picked, setPicked] = useState<string | null>(null)
  // The backend asks for the currency only when Yahoo doesn't report one (its 422 detail says so).
  const [needsCurrency, setNeedsCurrency] = useState(false)
  const add = useAddInstrument()
  const navigate = useNavigate()
  const term = useDebounced(query.trim(), 300)
  const search = useSymbolSearch(open ? term : "")

  const reset = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setQuery("")
      setSymbol("")
      setCurrency("")
      setPicked(null)
      setNeedsCurrency(false)
      add.reset()
    }
  }

  const addSymbol = (yahooSymbol: string, extra?: { currency?: string; name?: string }) => {
    setPicked(yahooSymbol)
    add.mutate(
      { yahooSymbol, extra: extra && Object.keys(extra).length ? extra : undefined },
      {
        onSuccess: (inst) => { reset(false); void navigate(`/instrument/${inst.id}`) },
        onError: (err) => {
          if (CURRENCY_REQUIRED.test(err.message)) {
            setSymbol(yahooSymbol)
            setNeedsCurrency(true)
          }
        },
      },
    )
  }

  const pick = (r: SearchResult) => {
    if (r.instrument_id !== null) {
      reset(false)
      void navigate(`/instrument/${r.instrument_id}`)
      return
    }
    addSymbol(r.symbol, { name: r.name })
  }

  const submitSymbol = (e: FormEvent) => {
    e.preventDefault()
    const yahooSymbol = symbol.trim()
    if (!yahooSymbol) return
    addSymbol(yahooSymbol, currency.trim() ? { currency: currency.trim() } : undefined)
  }

  const results = search.data ?? []
  const searching = term.length >= 2

  return (
    <Dialog open={open} onOpenChange={reset}>
      <Button onClick={() => setOpen(true)}><Search aria-hidden />Find a company or ETF</Button>
      <DialogContent aria-describedby="add-instrument-help" className="max-w-lg">
        <DialogTitle>Find a company or ETF</DialogTitle>
        <DialogDescription id="add-instrument-help">
          Search Yahoo Finance by name or ticker. Picking one adds it to the app and loads its price history. It stays
          marked as not available on XTB until you check it there.
        </DialogDescription>

        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Name or ticker
          <span className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nvidia, S&P 500, Vanguard…"
              autoComplete="off"
              spellCheck={false}
              className={cn(INPUT, "pl-8")}
            />
          </span>
        </label>

        {searching && (
          <div aria-live="polite" className="-mt-1 flex flex-col gap-2">
            {search.isPending ? (
              <p className="text-sm text-muted-foreground">Searching…</p>
            ) : search.isError ? (
              <p role="alert" className="text-sm text-warn first-letter:uppercase">{search.error.message}</p>
            ) : results.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing found. Try the company's full name or another spelling.</p>
            ) : (
              <>
                <ul aria-label="Search results" className="max-h-72 divide-y overflow-y-auto rounded-md border">
                  {results.map((r) => (
                    <ResultRow key={r.symbol} result={r} busy={add.isPending && picked === r.symbol}
                               disabled={add.isPending} onPick={() => pick(r)} />
                  ))}
                </ul>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  The same fund often trades on several exchanges. A European listing in EUR is usually simplest.
                  <TermHint k="ucits" />
                </p>
              </>
            )}
          </div>
        )}

        {add.isError && !needsCurrency && (
          <p id="add-instrument-error" role="alert" className="text-sm text-destructive first-letter:uppercase">
            {add.error.message}
          </p>
        )}

        <details open={needsCurrency || undefined} className="group rounded-md border px-3 py-2 text-sm">
          <summary className="cursor-pointer text-muted-foreground select-none hover:text-foreground">
            Know the exact Yahoo symbol?
          </summary>
          <form onSubmit={submitSymbol} className="mt-3 flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Yahoo symbol
              <input
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder="VWCE.DE"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={add.isError && needsCurrency}
                className={INPUT}
              />
            </label>
            {needsCurrency && (
              <>
                <p role="alert" className="text-sm text-warn">Yahoo doesn't say which currency {symbol} trades in. Enter it to add it.</p>
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  Listing currency
                  <input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} maxLength={3}
                         placeholder="EUR" className={INPUT} />
                </label>
              </>
            )}
            <Button type="submit" variant="outline" className="self-start" disabled={!symbol.trim() || add.isPending}>
              {add.isPending && picked === symbol.trim() ? "Checking…" : "Add by symbol"}
            </Button>
          </form>
        </details>

        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="ghost">Close</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
