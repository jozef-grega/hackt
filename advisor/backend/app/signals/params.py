"""Detector parameters (thresholds and windows) as currently set in Settings."""
from sqlalchemy.orm import Session

from app.db import get_setting

DETECTOR_PARAM_KEYS = (
    "quality_dip_drawdown_pct",
    "rsi_period",
    "rsi_oversold",
    "valuation_low_percentile",
    "breakout_volume_multiple",
    "breakout_volume_avg_days",
    "drift_threshold_pp",
    "tax_free_approaching_days",
)


def detector_params(session: Session) -> dict:
    return {k: get_setting(session, k) for k in DETECTOR_PARAM_KEYS}
