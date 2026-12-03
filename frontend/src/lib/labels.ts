// Display names for backend codes (themes, instrument types).

const THEME_WORDS: Record<string, string> = {
  ai: "AI", us: "US", nasdaq100: "Nasdaq-100", eurozone: "Eurozone", tech: "tech",
}

/** `ai-robotics` → `AI robotics`, `us-large-cap` → `US large cap`. */
export function themeLabel(theme: string | null | undefined): string {
  if (!theme) return "—"
  const words = theme.split("-").map((w) => THEME_WORDS[w] ?? w)
  const text = words.join(" ")
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function typeLabel(type: string): string {
  if (type === "etf") return "ETF"
  if (type === "stock") return "Stock"
  return type
}

/** Accumulating or distributing; unknown for stocks and unlabelled funds. */
export function distributionLabel(accumulating: boolean | null): string {
  if (accumulating === null) return "—"
  return accumulating ? "Accumulating" : "Distributing"
}
