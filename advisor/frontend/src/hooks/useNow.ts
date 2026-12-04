import { useEffect, useState } from "react"

/** The current time, refreshed every `intervalMs` so long-open pages notice when data turns stale. */
export function useNow(intervalMs = 10 * 60_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}
