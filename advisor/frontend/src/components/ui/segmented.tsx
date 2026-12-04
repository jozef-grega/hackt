import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

interface SegmentedProps<T extends string> {
  name: string
  legend: string
  /** Shown after the legend, such as an explanation button. */
  aside?: ReactNode
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  className?: string
}

/** A small set of exclusive choices as native radios, drawn as one segmented control. */
export function Segmented<T extends string>({ name, legend, aside, value, options, onChange, className }: SegmentedProps<T>) {
  return (
    <fieldset className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <legend className="mb-1.5 flex items-center gap-1 text-[0.8125rem] font-medium">{legend}{aside}</legend>
      <div className="inline-flex self-start rounded-md border border-input bg-background p-0.5">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "relative cursor-pointer rounded-[5px] px-3 py-1 text-sm text-muted-foreground transition-colors",
              "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
              o.value === value && "bg-secondary font-medium text-foreground",
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
