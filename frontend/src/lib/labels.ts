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

/** Detector names as the backend labels them (`notify.policy.DETECTOR_LABELS`). */
export const DETECTOR_LABELS: Record<string, string> = {
  quality_dip: "Quality dip",
  trend_breakout: "Trend breakout",
  oversold_quality: "Oversold quality",
  valuation_low: "Valuation low",
  tax_free_milestone: "Tax-free soon",
  allocation_drift: "Allocation drift",
  position_target_hit: "Target reached",
  position_stop_hit: "Stop level hit",
}

/** Ideas you act on by buying; position alerts are acted on by selling. */
export const BUY_DETECTORS = new Set(["quality_dip", "trend_breakout", "oversold_quality", "valuation_low"])
export const SELL_DETECTORS = new Set(["position_target_hit", "position_stop_hit"])

export function bucketTagLabel(tag: string): string {
  if (tag === "core") return "Core"
  if (tag === "opportunity") return "Opportunity"
  return tag
}
