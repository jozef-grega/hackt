import { ArrowRight, CircleAlert, CircleCheck } from "lucide-react"
import { Link } from "react-router"
import type { InvestmentCase } from "@/lib/types"

function Reasons({ id, title, items, tone }: { id: string; title: string; items: string[]; tone: "for" | "against" }) {
  const Icon = tone === "for" ? CircleCheck : CircleAlert
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 id={id} className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing stands out.</p>
      ) : (
        <ul aria-labelledby={id} className="flex flex-col gap-2">
          {items.map((r) => (
            <li key={r} className="flex gap-2 text-sm leading-snug">
              <Icon aria-hidden className={tone === "for" ? "mt-0.5 size-4 shrink-0 text-gain" : "mt-0.5 size-4 shrink-0 text-warn"} />
              <span>{r}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Why you might invest in it, and what to keep in mind, in plain words. */
export function WhyConsider({ data }: { data: InvestmentCase }) {
  return (
    <section aria-labelledby="why-heading" className="flex flex-col gap-4 rounded-lg border border-brass/30 bg-brass/[0.04] p-4 sm:p-5">
      <div className="flex flex-col gap-1.5">
        <h2 id="why-heading" className="text-xs font-medium tracking-wide text-brass uppercase">Why consider it</h2>
        <p className="font-display text-lg leading-snug font-semibold">{data.headline}</p>
        {data.idea_id !== null && (
          <Link to={`/ideas?event=${data.idea_id}`} className="inline-flex items-center gap-1 self-start text-sm font-medium text-brass hover:underline">
            Open the idea<ArrowRight aria-hidden className="size-3.5" />
          </Link>
        )}
        <p className="max-w-prose text-sm text-muted-foreground">{data.what}</p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-2">
        <Reasons id="why-for" title="In its favour" items={data.for} tone="for" />
        <Reasons id="why-against" title="Keep in mind" items={data.against} tone="against" />
      </div>
      <p className="text-xs text-muted-foreground">
        A summary of the stored figures, not a promise: past returns don't guarantee future ones.
      </p>
    </section>
  )
}
