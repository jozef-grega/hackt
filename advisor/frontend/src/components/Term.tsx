import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { Popover } from "radix-ui"
import { CircleHelp } from "lucide-react"
import { GLOSSARY, type TermKey } from "@/lib/glossary"
import { cn } from "@/lib/utils"

const OPEN_DELAY_MS = 250
const CLOSE_DELAY_MS = 150

/**
 * One explanation bubble. A mouse opens it by hovering; a click, tap, Enter or Space pins it open
 * until a second click, Escape or a click elsewhere. The trigger is our own button (not
 * Popover.Trigger) so hover and click can share one open state without fighting.
 */
function Explained({ k, trigger, label, className }: {
  k: TermKey
  trigger: ReactNode
  /** Accessible name when the trigger has no text of its own. */
  label?: string
  className?: string
}) {
  const entry = GLOSSARY[k]
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const button = useRef<HTMLButtonElement>(null)
  const contentId = useId()
  const open = hovered || pinned

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const hoverTo = (next: boolean) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setHovered(next), next ? OPEN_DELAY_MS : CLOSE_DELAY_MS)
  }
  const close = () => {
    window.clearTimeout(timer.current)
    setHovered(false)
    setPinned(false)
  }

  return (
    <Popover.Root open={open} onOpenChange={(next) => { if (!next) close() }}>
      <Popover.Anchor asChild>
        <button
          ref={button}
          type="button"
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? contentId : undefined}
          aria-haspopup="dialog"
          data-term={k}
          onPointerEnter={(e) => { if (e.pointerType === "mouse") hoverTo(true) }}
          onPointerLeave={(e) => { if (e.pointerType === "mouse") hoverTo(false) }}
          onClick={(e) => {
            // Inside a link, a label or a sortable header, explaining must not also trigger that.
            e.preventDefault()
            e.stopPropagation()
            window.clearTimeout(timer.current)
            if (pinned) close()
            else setPinned(true)
          }}
          className={cn("rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60", className)}
        >
          {trigger}
        </button>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          id={contentId}
          role="dialog"
          aria-label={entry.title}
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          // Text only: keep focus where it is, so hovering never steals it.
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          // A press on the trigger itself is handled by its click, not as a click outside.
          onInteractOutside={(e) => { if (button.current?.contains(e.target as Node)) e.preventDefault() }}
          onPointerEnter={(e) => { if (e.pointerType === "mouse") hoverTo(true) }}
          onPointerLeave={(e) => { if (e.pointerType === "mouse") hoverTo(false) }}
          className={cn(
            "z-50 flex w-[min(20rem,calc(100vw-1.5rem))] flex-col gap-1.5 rounded-lg border bg-popover px-3.5 py-3 text-left text-popover-foreground shadow-lg shadow-black/20",
            "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none",
          )}
        >
          <p className="text-sm font-semibold leading-snug">{entry.title}</p>
          <p className="text-[0.8125rem] leading-relaxed text-popover-foreground/85">{entry.body}</p>
          {"inApp" in entry && (
            <p className="border-t pt-1.5 text-[0.8125rem] leading-relaxed text-muted-foreground">{entry.inApp}</p>
          )}
          <Popover.Arrow className="fill-popover stroke-border" width={12} height={6} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/**
 * A financial term with its explanation: dotted underline, bubble on hover or click.
 * Children default to the glossary title.
 */
export function Term({ k, children, className }: { k: TermKey; children?: ReactNode; className?: string }) {
  return (
    <Explained
      k={k}
      trigger={children ?? GLOSSARY[k].title}
      className={cn(
        "cursor-help text-inherit underline decoration-current/45 decoration-dotted underline-offset-[3px] hover:decoration-brass",
        "[font:inherit] [letter-spacing:inherit]",
        className,
      )}
    />
  )
}

/** A small "?" that explains a term, for places where the label itself is a control or plain text. */
export function TermHint({ k, className }: { k: TermKey; className?: string }) {
  return (
    <Explained
      k={k}
      label={`What is ${GLOSSARY[k].title}?`}
      trigger={<CircleHelp aria-hidden className="size-3.5" />}
      className={cn(
        "inline-flex size-4 shrink-0 cursor-help items-center justify-center align-[-0.2em] text-muted-foreground/70 hover:text-brass",
        className,
      )}
    />
  )
}
