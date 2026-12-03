import { Component, Suspense, type ErrorInfo, type ReactNode } from "react"
import { Button } from "@/components/ui/button"

function PageFallback() {
  return (
    <div aria-busy="true" className="grid gap-3 sm:grid-cols-3">
      <span className="sr-only">Loading…</span>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden className="h-34 animate-pulse rounded-lg border bg-card motion-reduce:animate-none" />
      ))}
    </div>
  )
}

function isChunkError(error: Error): boolean {
  return /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError/i.test(error.message)
}

interface State { error: Error | null }

class Boundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Page failed to render", error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border bg-card p-6">
        <h2 className="text-lg font-semibold">This page could not be shown</h2>
        <p className="text-sm text-muted-foreground">
          {isChunkError(error)
            ? "The app was updated since you opened this tab. Reload to get the latest version."
            : "Something went wrong while showing this page. Reloading usually fixes it."}
        </p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </div>
    )
  }
}

/** Keeps the shell usable when a lazy page fails to load. `resetKey` (the path) clears the error on navigation. */
export function PageBoundary({ resetKey, children }: { resetKey: string; children: ReactNode }) {
  return (
    <Boundary key={resetKey}>
      <Suspense fallback={<PageFallback />}>{children}</Suspense>
    </Boundary>
  )
}
