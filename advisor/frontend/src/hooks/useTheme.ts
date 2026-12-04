import { useSyncExternalStore } from "react"

export type Theme = "dark" | "light"

export const THEME_STORAGE_KEY = "advisor-theme"

/** Dark is the default; light is only used when the person picked it. */
function storedTheme(): Theme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark"
  } catch {
    return "dark"
  }
}

// One theme for the whole app, so every toggle shows the same state.
let current: Theme = storedTheme()
const listeners = new Set<() => void>()

export function setTheme(theme: Theme) {
  current = theme
  document.documentElement.classList.toggle("dark", theme === "dark")
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // storage unavailable: the choice lasts for this visit only
  }
  listeners.forEach((l) => l())
}

export function toggleTheme() {
  setTheme(current === "dark" ? "light" : "dark")
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, () => current)
  return { theme, setTheme, toggle: toggleTheme }
}
