import { useMemo } from "react"
import { ColorType, type DeepPartial, type ChartOptions } from "lightweight-charts"
import { type Theme, useTheme } from "@/hooks/useTheme"

/** Canvas charts can't read CSS variables, so the design tokens are copied in when the theme changes. */
export interface ChartColours {
  text: string
  muted: string
  border: string
  grid: string
  gain: string
  loss: string
  brass: string
  blue: string
  violet: string
}

// Used when a token can't be read (tests, or before the stylesheet loads).
const FALLBACK: Record<Theme, ChartColours> = {
  dark: {
    text: "#e7eaf0", muted: "#8d98ad", border: "#243149", grid: "#243149", gain: "#6fc7a3",
    loss: "#ef837d", brass: "#d8b26e", blue: "#7aa7d9", violet: "#b49ae0",
  },
  light: {
    text: "#111b2e", muted: "#556178", border: "#d5dbe5", grid: "#d5dbe5", gain: "#13795a",
    loss: "#c0392f", brass: "#85601f", blue: "#3f6fa8", violet: "#7b5cb8",
  },
}

const TOKENS: Record<keyof ChartColours, string> = {
  text: "--foreground", muted: "--muted-foreground", border: "--border", grid: "--border",
  gain: "--gain", loss: "--loss", brass: "--brass", blue: "--chart-2", violet: "--chart-4",
}

export function readChartColours(theme: Theme): ChartColours {
  const style = getComputedStyle(document.documentElement)
  const out = { ...FALLBACK[theme] }
  for (const [key, token] of Object.entries(TOKENS) as [keyof ChartColours, string][]) {
    const value = style.getPropertyValue(token).trim()
    if (value) out[key] = value
  }
  return out
}

/** `#rrggbb` plus an alpha, as `rgba()`; other colour strings are returned unchanged. */
export function withAlpha(colour: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour)
  if (!m) return colour
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16))
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** The current theme's chart colours; a new object whenever the theme changes. */
export function useChartColours(): ChartColours {
  const { theme } = useTheme()
  return useMemo(() => readChartColours(theme), [theme])
}

export function baseChartOptions(c: ChartColours): DeepPartial<ChartOptions> {
  return {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: "transparent" },
      textColor: c.muted,
      fontFamily: "'Public Sans Variable', ui-sans-serif, system-ui, sans-serif",
      fontSize: 11,
      // TradingView is credited by a text link under the price chart instead of a logo on every canvas.
      attributionLogo: false,
      panes: { separatorColor: c.border, separatorHoverColor: withAlpha(c.muted, 0.25) },
    },
    grid: {
      vertLines: { visible: false },
      horzLines: { color: withAlpha(c.grid, 0.6) },
    },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderColor: c.border, fixLeftEdge: true, fixRightEdge: true },
    crosshair: {
      vertLine: { color: withAlpha(c.muted, 0.6), labelBackgroundColor: c.border },
      horzLine: { color: withAlpha(c.muted, 0.6), labelBackgroundColor: c.border },
    },
    localization: { locale: "sk-SK" },
  }
}
