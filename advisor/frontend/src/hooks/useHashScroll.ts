import { useEffect } from "react"
import { useLocation } from "react-router"

/**
 * Scroll to the element a link's #hash names, such as /#deposit-planner. Pages load lazily and fill in
 * after their data arrives, so it keeps looking for a couple of seconds.
 */
export function useHashScroll() {
  const { hash, pathname } = useLocation()
  useEffect(() => {
    if (!hash) return
    const id = decodeURIComponent(hash.slice(1))
    let frame = 0
    let tries = 0
    const look = () => {
      const el = document.getElementById(id)
      if (el) {
        el.scrollIntoView?.({ behavior: "smooth", block: "start" })
        return
      }
      if (++tries < 120) frame = requestAnimationFrame(look)
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [hash, pathname])
}
