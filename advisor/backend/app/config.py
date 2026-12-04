from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR: Path = REPO_ROOT / "data"

DEFAULTS: dict[str, object] = {
    "tz": "Europe/Bratislava",
    # orders / alerts
    "min_order_eur": 25,
    "alert_position_eur": 1000,
    "deposit_cheapness_margin": 15,
    # opportunity cap (% of portfolio, warning only)
    "opportunity_cap_cautious": 10,
    "opportunity_cap_balanced": 20,
    "opportunity_cap_growth": 30,
    # default allocation (world / nasdaq100 / tech)
    "allocation_cautious": {"world": 80, "nasdaq100": 15, "tech": 5},
    "allocation_balanced": {"world": 60, "nasdaq100": 25, "tech": 15},
    "allocation_growth": {"world": 40, "nasdaq100": 35, "tech": 25},
    # signals
    "quality_dip_drawdown_pct": 20,
    "rsi_period": 14,
    "rsi_oversold": 30,
    "valuation_low_percentile": 10,
    "breakout_volume_multiple": 1.5,
    "breakout_volume_avg_days": 50,
    "drift_threshold_pp": 5,
    "tax_free_approaching_days": 30,
    "alert_cooldown_days": 14,
    # notifications
    "notify_min_score": 60,
    "notify_max_per_day": 3,
    "notify_quiet_start": "22:00",
    "notify_quiet_end": "07:30",
    "notify_weekly_digest": False,
    "notify_phone": True,
    "notify_pc": True,
    "notify_monthly_deposit_reminder": False,
    "notify_enabled": True,  # master switch
    "notify_detectors": {
        "quality_dip": True, "trend_breakout": True, "oversold_quality": True,
        "valuation_low": True, "tax_free_milestone": True, "allocation_drift": True,
        "position_target_hit": True, "position_stop_hit": True,
    },
    "ntfy_server": "https://ntfy.sh",
    "ntfy_topic": None,
    "app_base_url": "http://127.0.0.1:8000",
    # first-days checklist (see app/advice/setup.py)
    "setup_profile_confirmed": False,
    "setup_notifications_done": False,
    "setup_holdings_done": False,
    "setup_dismissed": False,
    # tax
    "tax_rate_low": 0.19,
    "tax_threshold_eur": 48441.43,
    "tax_rate_high": 0.25,
    "tax_short_term_exemption_eur": 500,
    "tax_long_term_exemption_cap_eur": 500000,
    "tax_health_levy_enabled": False,
    "tax_health_levy_rate": 0.15,
    "tax_other_income_eur": 0,
    # refresh schedule
    "daily_update_time": "22:30",
    "daily_update_days": "mon-fri",
    "intraday_interval_minutes": 30,
    "intraday_start": "15:30",
    "intraday_end": "22:00",
    "intraday_days": "mon-fri",
}
