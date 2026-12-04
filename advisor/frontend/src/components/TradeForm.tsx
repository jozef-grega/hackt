import { type FormEvent, type ReactNode, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { Segmented } from "@/components/ui/segmented"
import { useAddTrade, useInstruments } from "@/hooks/queries"
import { ambiguousAmount, parseAmount } from "@/lib/amount"
import { FIELD_ERROR, HINT, INPUT, LABEL } from "@/lib/controls"
import { isoDay } from "@/lib/format"
import type { BucketTag, InstrumentRow, Trade, TradeIn } from "@/lib/types"
import { cn } from "@/lib/utils"
import { TermHint } from "@/components/Term"
import type { TermKey } from "@/lib/glossary"

export type TradeDraft = Partial<Pick<TradeIn,
  "instrument_id" | "side" | "bucket_tag" | "signal_event_id" | "target_price" | "stop_price" | "note">>

interface TradeFormProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Prefilled values, e.g. from an idea. */
  initial?: TradeDraft
  title?: string
  description?: ReactNode
  onSaved?: (trade: Trade) => void
}

/** A number as the user would type it back: sk-SK decimal comma, no grouping. */
const asTyped = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","))

const isMinor = (currency: string) => currency === "GBp" || currency === "GBX"

/** Prices of a GBp/GBX listing are quoted in pence. */
function currencyLabel(currency: string): string {
  return isMinor(currency) ? "GBp, pence" : currency
}

/** Fees are always in major units of the trade currency (the backend doesn't scale them like prices). */
function feesCurrencyLabel(currency: string): string {
  return isMinor(currency) ? "GBP, pounds" : currency
}

type Errors = Partial<Record<"instrument" | "date" | "qty" | "price" | "fees" | "fxFee" | "target" | "stop", string>>

function NumberField({ id, label, term, value, onChange, error, hint, placeholder }: {
  id: string; label: string; term?: TermKey; value: string; onChange: (v: string) => void; error?: string; hint?: string; placeholder?: string
}) {
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="flex items-center gap-1">
        <label htmlFor={id} className={LABEL}>{label}</label>
        {term && <TermHint k={term} />}
      </span>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={INPUT}
      />
      {hint && !error && <p id={`${id}-hint`} className={HINT}>{hint}</p>}
      {error && <p id={`${id}-error`} className={FIELD_ERROR}>{error}</p>}
    </div>
  )
}

function TradeFormBody({ initial = {}, instruments, onSaved, onClose }: {
  initial?: TradeDraft; instruments: InstrumentRow[] | undefined; onSaved?: (t: Trade) => void; onClose: () => void
}) {
  const id = useId()
  const add = useAddTrade()
  const [instrumentId, setInstrumentId] = useState<number | null>(initial.instrument_id ?? null)
  const [side, setSide] = useState<"buy" | "sell">(initial.side ?? "buy")
  const [bucket, setBucket] = useState<BucketTag>(initial.bucket_tag ?? "core")
  const [date, setDate] = useState(isoDay())
  const [qty, setQty] = useState("")
  const [price, setPrice] = useState("")
  const [fees, setFees] = useState("")
  const [fxFee, setFxFee] = useState("")
  const [target, setTarget] = useState(asTyped(initial.target_price))
  const [stop, setStop] = useState(asTyped(initial.stop_price))
  const [note, setNote] = useState(initial.note ?? "")
  const [errors, setErrors] = useState<Errors>({})

  const instrument = instruments?.find((i) => i.id === instrumentId) ?? null
  const currency = instrument?.currency ?? null
  const cur = currency ? ` (${currencyLabel(currency)})` : ""
  const feesCur = currency ? ` (${feesCurrencyLabel(currency)})` : ""
  // Buying something not quoted in EUR, XTB converts the account's euros and charges for it.
  const converts = currency !== null && currency !== "EUR"

  function submit(e: FormEvent) {
    e.preventDefault()
    const next: Errors = {}
    const q = parseAmount(qty, 6)
    const p = parseAmount(price, 4)
    const f = fees.trim() ? parseAmount(fees, 2) : 0
    const fx = converts && fxFee.trim() ? parseAmount(fxFee, 2) : 0
    const t = side === "buy" && target.trim() ? parseAmount(target, 4) : null
    const s = side === "buy" && stop.trim() ? parseAmount(stop, 4) : null
    if (!instrument) next.instrument = "Choose the instrument you traded."
    // noValidate skips the input's own max, so check the date here.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > isoDay()) next.date = "Enter the trade date, today or earlier."
    if (q === null || q <= 0) next.qty = ambiguousAmount(qty, 6) ?? "Enter a quantity, such as 2 or 0,5."
    if (p === null) next.price = ambiguousAmount(price, 4) ?? "Enter a price, such as 101,25."
    if (f === null) next.fees = "Enter fees, such as 1,50, or leave it empty."
    if (fx === null) next.fxFee = "Enter the conversion fee in euros, such as 2,40, or leave it empty."
    if (side === "buy" && target.trim() && t === null) next.target = ambiguousAmount(target, 4) ?? "Enter a price, or leave it empty."
    if (side === "buy" && stop.trim() && s === null) next.stop = ambiguousAmount(stop, 4) ?? "Enter a price, or leave it empty."
    if (t !== null && s !== null && s >= t) next.stop = "The stop should be below the target."
    setErrors(next)
    if (Object.keys(next).length || !instrument || q === null || p === null || f === null || fx === null) return

    const trade: TradeIn = {
      date, instrument_id: instrument.id, side, qty: q, price: p, fees: f, fx_fee_eur: fx, currency: instrument.currency,
      bucket_tag: bucket,
      signal_event_id: initial.signal_event_id ?? null,
      target_price: t, stop_price: s,
      note: note.trim() || null,
    }
    add.mutate(trade, {
      onSuccess: (saved) => { onSaved?.(saved); onClose() },
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
          <label htmlFor={`${id}-instrument`} className={LABEL}>Instrument</label>
          <select
            id={`${id}-instrument`}
            value={instrumentId ?? ""}
            onChange={(e) => setInstrumentId(e.target.value ? Number(e.target.value) : null)}
            aria-invalid={errors.instrument ? true : undefined}
            aria-describedby={errors.instrument ? `${id}-instrument-error` : `${id}-instrument-hint`}
            className={INPUT}
          >
            <option value="">{instruments ? "Choose…" : "Loading instruments…"}</option>
            {instruments?.map((i) => <option key={i.id} value={i.id}>{i.symbol} ({i.name})</option>)}
          </select>
          {errors.instrument
            ? <p id={`${id}-instrument-error`} className={FIELD_ERROR}>{errors.instrument}</p>
            : <p id={`${id}-instrument-hint`} className={HINT}>{currency ? `Prices in ${currencyLabel(currency)}, the listing currency.` : "Prices are entered in the listing currency."}</p>}
        </div>

        <Segmented name={`${id}-side`} legend="Side" value={side} onChange={setSide}
                   options={[{ value: "buy", label: "Buy" }, { value: "sell", label: "Sell" }]} />
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-date`} className={LABEL}>Date</label>
          <input id={`${id}-date`} type="date" required max={isoDay()} value={date}
                 onChange={(e) => setDate(e.target.value || isoDay())}
                 aria-invalid={errors.date ? true : undefined}
                 aria-describedby={errors.date ? `${id}-date-error` : undefined} className={INPUT} />
          {errors.date && <p id={`${id}-date-error`} className={FIELD_ERROR}>{errors.date}</p>}
        </div>

        <NumberField id={`${id}-qty`} label="Quantity" value={qty} onChange={setQty} error={errors.qty} />
        <NumberField id={`${id}-price`} label={`Price per unit${cur}`} value={price} onChange={setPrice} error={errors.price} />
        <NumberField id={`${id}-fees`} label={`Fees${feesCur}`} term="fees" value={fees} onChange={setFees} error={errors.fees} placeholder="0" />
        {converts && (
          <NumberField id={`${id}-fxfee`} label="Currency conversion fee (EUR)" term="fx_fee" value={fxFee} onChange={setFxFee}
                       error={errors.fxFee} placeholder="0"
                       hint={`What XTB charged to change your euros into ${currencyLabel(currency)}. It's in your XTB history.`} />
        )}

        <Segmented name={`${id}-bucket`} legend="Bucket" aside={<TermHint k="core_or_opportunity" />} value={bucket} onChange={setBucket}
                   options={[{ value: "core", label: "Core" }, { value: "opportunity", label: "Opportunity" }]} />

        {side === "buy" && (
          <>
            <NumberField id={`${id}-target`} label={`Target price${cur}`} term="price_target" value={target} onChange={setTarget}
                         error={errors.target} hint="Optional. You get an alert when it's reached." />
            <NumberField id={`${id}-stop`} label={`Stop price${cur}`} term="stop" value={stop} onChange={setStop}
                         error={errors.stop} hint="Optional. You get an alert if the price falls to it." />
          </>
        )}

        <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
          <label htmlFor={`${id}-note`} className={LABEL}>Note</label>
          <input id={`${id}-note`} value={note} onChange={(e) => setNote(e.target.value)} autoComplete="off"
                 placeholder="Optional" className={INPUT} />
        </div>
      </div>

      <p className={cn(HINT, "-mt-1")}>
        {bucket === "core"
          ? "Core holdings follow your target allocation and are topped up by deposits."
          : "Opportunity positions are tracked against their target and stop, and count toward your opportunity cap."}
      </p>

      {add.isError && <p role="alert" className={FIELD_ERROR}>{add.error.message}</p>}

      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="ghost">Cancel</Button></DialogClose>
        <Button type="submit" disabled={add.isPending}>{add.isPending ? "Saving…" : "Save trade"}</Button>
      </DialogFooter>
    </form>
  )
}

/** Record a buy or sell made on XTB. The server checks it against your open lots. */
export function TradeForm({ open, onOpenChange, initial, title = "Record a trade", description, onSaved }: TradeFormProps) {
  const instruments = useInstruments()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {description ?? "Enter it as it shows in your XTB history. Sells use your oldest lots first."}
        </DialogDescription>
        <TradeFormBody initial={initial} instruments={instruments.data} onSaved={onSaved} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
