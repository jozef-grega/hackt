import { type FormEvent, useState } from "react"
import { Plus } from "lucide-react"
import { useNavigate } from "react-router"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { useAddInstrument } from "@/hooks/queries"

/** Start of the backend's 422 detail when it needs the listing currency from the user. */
const CURRENCY_REQUIRED = /^currency could not be determined/i

const INPUT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive"

/** Add an instrument by its Yahoo Finance symbol; it starts as not available on XTB until checked. */
export function AddInstrumentDialog() {
  const [open, setOpen] = useState(false)
  const [symbol, setSymbol] = useState("")
  const [currency, setCurrency] = useState("")
  const add = useAddInstrument()
  const navigate = useNavigate()
  // The backend asks for the currency only when Yahoo doesn't report one (its 422 detail says so).
  const [needsCurrency, setNeedsCurrency] = useState(false)

  const reset = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setSymbol("")
      setCurrency("")
      setNeedsCurrency(false)
      add.reset()
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const yahooSymbol = symbol.trim()
    if (!yahooSymbol) return
    add.mutate(
      { yahooSymbol, extra: currency.trim() ? { currency: currency.trim() } : undefined },
      {
        onSuccess: (inst) => { reset(false); void navigate(`/instrument/${inst.id}`) },
        onError: (err) => { if (CURRENCY_REQUIRED.test(err.message)) setNeedsCurrency(true) },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <Button onClick={() => setOpen(true)}><Plus aria-hidden />Add instrument</Button>
      <DialogContent aria-describedby="add-instrument-help">
        <DialogTitle>Add an instrument</DialogTitle>
        <DialogDescription id="add-instrument-help">
          Use the symbol as Yahoo Finance lists it, such as VWCE.DE or ASML.AS. Its price history is checked and loaded
          now. It stays marked as not available on XTB until you check it there.
        </DialogDescription>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Yahoo symbol
            <input
              autoFocus
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={add.isError}
              aria-describedby={add.isError ? "add-instrument-error" : undefined}
              className={INPUT}
            />
          </label>
          {needsCurrency && (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Listing currency
              <input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} maxLength={3}
                     placeholder="EUR" className={INPUT} />
            </label>
          )}
          {add.isError && (
            <p id="add-instrument-error" role="alert" className="text-sm text-destructive first-letter:uppercase">
              {add.error.message}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="ghost">Cancel</Button></DialogClose>
            <Button type="submit" disabled={!symbol.trim() || add.isPending}>
              {add.isPending ? "Checking…" : "Add instrument"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
