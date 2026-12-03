import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

interface SwitchProps extends Omit<ComponentProps<"button">, "onChange" | "role"> {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}

/** An on/off control (`role=switch`); label it with `aria-label` or `aria-labelledby`. */
export function Switch({ checked, onCheckedChange, className, disabled, ...props }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full border transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
        checked ? "border-brass bg-brass" : "border-input bg-secondary",
        className,
      )}
      {...props}
    >
      <span aria-hidden className={cn(
        "absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full transition-[left] motion-reduce:transition-none",
        checked ? "left-[1.1rem] bg-primary-foreground" : "left-0.5 bg-muted-foreground",
      )} />
    </button>
  )
}
