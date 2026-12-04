// Shared API fixtures for component tests (values follow the backend defaults).
import type { Bucket, InstrumentRow, Settings } from "@/lib/types"

export const settingsFixture: Settings = {
  tz: "Europe/Bratislava",
  min_order_eur: 25, alert_position_eur: 1000, deposit_cheapness_margin: 15,
  opportunity_cap_cautious: 10, opportunity_cap_balanced: 20, opportunity_cap_growth: 30, opportunity_cap_pct: 20,
  allocation_cautious: { world: 80, nasdaq100: 15, tech: 5 },
  allocation_balanced: { world: 60, nasdaq100: 25, tech: 15 },
  allocation_growth: { world: 40, nasdaq100: 35, tech: 25 },
  quality_dip_drawdown_pct: 20, rsi_period: 14, rsi_oversold: 30, valuation_low_percentile: 10,
  breakout_volume_multiple: 1.5, breakout_volume_avg_days: 50, drift_threshold_pp: 5,
  tax_free_approaching_days: 30, alert_cooldown_days: 14,
  notify_min_score: 60, notify_max_per_day: 3, notify_quiet_start: "22:00", notify_quiet_end: "07:30",
  notify_weekly_digest: false, notify_phone: true, notify_pc: true, notify_monthly_deposit_reminder: false,
  notify_enabled: true,
  notify_detectors: {
    quality_dip: true, trend_breakout: true, oversold_quality: true, valuation_low: true,
    tax_free_milestone: true, allocation_drift: true, position_target_hit: true, position_stop_hit: true,
  },
  ntfy_server: "https://ntfy.sh", ntfy_topic: "advisor-s3cretTopic123", app_base_url: "http://127.0.0.1:8000",
  setup_profile_confirmed: false, setup_notifications_done: false, setup_holdings_done: false, setup_dismissed: false,
  tax_rate_low: 0.19, tax_threshold_eur: 48441.43, tax_rate_high: 0.25, tax_short_term_exemption_eur: 500,
  tax_long_term_exemption_cap_eur: 500000, tax_health_levy_enabled: false, tax_health_levy_rate: 0.15,
  tax_other_income_eur: 0,
  daily_update_time: "22:30", daily_update_days: "mon-fri", intraday_interval_minutes: 30,
  intraday_start: "15:30", intraday_end: "22:00", intraday_days: "mon-fri",
  risk_profile: "balanced",
}

export function instrumentRow(id: number, symbol: string, name: string, extra: Partial<InstrumentRow> = {}): InstrumentRow {
  return {
    id, symbol, name, type: "etf", theme: null, currency: "EUR", ucits: true, accumulating: true, xtb_available: true,
    on_watchlist: false, latest_price: 100, return_1y: 0.1, cheapness: 50, top_signal_score: null,
    last_price_date: "2026-12-02", stale: false, ...extra,
  }
}

export const instrumentsFixture: InstrumentRow[] = [
  instrumentRow(1, "VWCE", "Vanguard FTSE All-World"),
  instrumentRow(2, "SXRV", "iShares Nasdaq 100"),
  instrumentRow(3, "ASML", "ASML Holding", { type: "stock", currency: "EUR" }),
  instrumentRow(4, "MSFT", "Microsoft", { type: "stock", currency: "USD" }),
  instrumentRow(5, "IUIT", "iShares S&P 500 IT Sector"),
]

export const bucketsFixture: Bucket[] = [
  { key: "world", name: "World", target_pct: 60, preferred_instrument_id: 1, alternative_ids: [] },
  { key: "nasdaq100", name: "Nasdaq-100", target_pct: 25, preferred_instrument_id: 2, alternative_ids: [] },
  { key: "tech", name: "Tech", target_pct: 15, preferred_instrument_id: 5, alternative_ids: [3] },
]
