import { useEffect, useRef, useState } from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"

type CopyState = "idle" | "copied" | "failed"

/** Copies one line of text, says so, and says how to copy by hand when the browser refuses. */
export function CopyButton({ text }: { text: string }) {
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
