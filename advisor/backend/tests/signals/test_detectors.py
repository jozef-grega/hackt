from datetime import date, timedelta

import numpy as np
import pytest
import pandas as pd

from app.models import Instrument
from app.portfolio.lots import Holding, Lot
from app.signals.base import InstrumentContext
from app.signals.detectors import (
    REGISTRY, BucketDrift, allocation_drift, tax_free_milestone,
)

GOOD = {"revenue_growth_yoy": 0.1, "operating_margin": 0.2, "free_cash_flow": 5.0}


def inst(type_="stock", xtb=True):
    return Instrument(id=7, symbol="TST", yahoo_symbol="TST", name="Test", exchange="X", currency="EUR",
                      type=type_, xtb_available=xtb, ucits=(type_ == "etf"))


def frame(close, volume=None):
    close = np.asarray(close, dtype=float)
    idx = pd.date_range("2022-01-03", periods=len(close), freq="B")
    vol = np.full(len(close), 1000.0) if volume is None else np.asarray(volume, dtype=float)
    return pd.DataFrame({"open": close, "high": close, "low": close, "close": close,
                         "adj_close": close, "volume": vol}, index=idx)


def ctx(df, type_="stock", fundamentals=None, pe_history=None, xtb=True, params=None):
    return InstrumentContext(inst(type_, xtb), df, fundamentals, pe_history, params or {})


def dipped(n_up=300, n_down=100, top=150.0, bottom=105.0):
    return np.concatenate([np.linspace(100, top, n_up), np.linspace(top, bottom, n_down)])


def rising(n=400, end=200.0):
    return np.linspace(100, end, n)


def check_metrics(r):
    assert {"price", "annual_volatility", "max_drawdown"} <= set(r.metrics)
    assert 0 <= r.score <= 100


# quality_dip
def test_quality_dip_positive():
    r = REGISTRY["quality_dip"].evaluate(ctx(frame(dipped()), fundamentals=GOOD))
    assert r is not None and r.price_only is False
    # 50, +2 per point of dip past 20 %, +10 for strong growth and margin, -10 still at its year low.
    assert abs(r.score - (50 + (30 - 20) * 2 + 10 - 10)) < 1e-6
    # A partial recovery (+30 %), not all the way back to the 150 high; stop 15 % below.
    assert r.exit_target == pytest.approx(105 * 1.30) and abs(r.stop - 105 * 0.85) < 1e-6
    assert "Down 30%" in r.reasons[0] and "150.00" in r.reasons[0]
    check_metrics(r)


def test_quality_dip_negative():
    assert REGISTRY["quality_dip"].evaluate(ctx(frame(rising()), fundamentals=GOOD)) is None
    bad = {**GOOD, "free_cash_flow": -1.0}
    assert REGISTRY["quality_dip"].evaluate(ctx(frame(dipped()), fundamentals=bad)) is None


def test_quality_dip_etf_intact_year_ago():
    r = REGISTRY["quality_dip"].evaluate(ctx(frame(dipped(500, 100)), type_="etf"))
    assert r is not None and r.price_only is False
    falling = np.linspace(200, 100, 600)  # below its SMA200 a year ago
    assert REGISTRY["quality_dip"].evaluate(ctx(frame(falling), type_="etf")) is None


def test_quality_dip_price_only_without_fundamentals():
    r = REGISTRY["quality_dip"].evaluate(ctx(frame(dipped()), fundamentals=None))
    assert r is not None and r.price_only is True
    assert abs(r.score - (50 + 20 - 10 - 10)) < 1e-6  # price-only and still at its year low


def test_quality_dip_is_not_a_crash():
    # A stock that halved is pricing a real problem; an ETF down over 35 % likewise.
    assert REGISTRY["quality_dip"].evaluate(ctx(frame(dipped(bottom=72.0)), fundamentals=GOOD)) is None  # -52 %
    assert REGISTRY["quality_dip"].evaluate(ctx(frame(dipped(500, 100, bottom=93.0)), type_="etf")) is None  # -38 %


def test_quality_dip_is_most_attractive_at_a_moderate_depth():
    def score(bottom):
        # Fell to the bottom, then bounced 5 %, so it isn't at its year low.
        close = np.concatenate([dipped(bottom=bottom), np.linspace(bottom, bottom * 1.05, 10)])
        return REGISTRY["quality_dip"].evaluate(ctx(frame(close), fundamentals=GOOD)).score
    s25, s35, s45 = score(150 * 0.75 / 1.05), score(150 * 0.65 / 1.05), score(150 * 0.55 / 1.05)
    assert s25 < s35 and s45 < s35
    assert s35 == pytest.approx(90)  # 50 + 30 depth + 10 quality: the ceiling


def test_no_rule_scores_above_90():
    vol = np.full(400, 1000.0)
    vol[-1] = 50000.0
    assert REGISTRY["trend_breakout"].evaluate(ctx(frame(rising(), vol))).score <= 90
    crash = np.concatenate([np.linspace(100, 200, 390), np.linspace(200, 170, 10)])
    r = REGISTRY["oversold_quality"].evaluate(ctx(frame(crash)))
    assert r is None or r.score <= 90


def test_valuation_low_marks_down_cheapness_from_a_collapse():
    close = np.concatenate([np.linspace(100, 200, 400), np.linspace(200, 90, 200)])  # -55 %
    df = frame(close)
    pe = pd.Series(np.linspace(10, 30, 600), index=df.index)
    r = REGISTRY["valuation_low"].evaluate(ctx(df, fundamentals={"pe_ttm": 9.0}, pe_history=pe))
    assert r is not None and r.score == pytest.approx(90 - 15)
    assert any("fall from its 52-week high" in x for x in r.reasons)


# trend_breakout
def test_trend_breakout_positive():
    vol = np.full(400, 1000.0)
    vol[-1] = 3000.0
    r = REGISTRY["trend_breakout"].evaluate(ctx(frame(rising(), vol)))
    assert r is not None
    assert abs(r.score - 80) < 1e-6  # 55 + min(25, 1.5*25)
    assert abs(r.exit_target - 200 * 1.15) < 1e-6
    assert r.stop >= 200 * 0.92
    assert "52-week high" in r.reasons[0]
    check_metrics(r)


def test_trend_breakout_negative_low_volume_or_no_breakout():
    assert REGISTRY["trend_breakout"].evaluate(ctx(frame(rising()))) is None
    vol = np.full(400, 1000.0)
    vol[-1] = 3000.0
    assert REGISTRY["trend_breakout"].evaluate(ctx(frame(dipped(), vol))) is None


# oversold_quality
def oversold_prices():
    return np.concatenate([np.linspace(100, 200, 390), np.linspace(200, 185, 10)])


def test_oversold_quality_positive():
    r = REGISTRY["oversold_quality"].evaluate(ctx(frame(oversold_prices())))
    assert r is not None
    assert r.metrics["rsi"] < 30 and r.metrics["price"] > r.metrics["sma200"]
    assert abs(r.score - min(90, 60 + (30 - r.metrics["rsi"]) * 2)) < 1e-6
    assert abs(r.exit_target - r.metrics["sma50"]) < 1e-9
    assert abs(r.stop - r.metrics["sma200"] * 0.97) < 1e-9
    check_metrics(r)


def test_oversold_quality_negative():
    assert REGISTRY["oversold_quality"].evaluate(ctx(frame(rising()))) is None
    below = np.linspace(200, 100, 400)  # oversold but under SMA200
    assert REGISTRY["oversold_quality"].evaluate(ctx(frame(below))) is None


# valuation_low
def cheap_prices(n=600):
    return np.concatenate([np.full(n - 100, 100.0), np.linspace(100, 60, 100)])


def test_valuation_low_positive_with_pe_history():
    df = frame(cheap_prices())
    pe = pd.Series(np.linspace(10, 30, 600), index=df.index)
    r = REGISTRY["valuation_low"].evaluate(ctx(df, fundamentals={"pe_ttm": 9.0}, pe_history=pe))
    assert r is not None and r.price_only is False
    assert r.score >= 60 and r.exit_target is None and r.stop is None
    assert r.metrics["pe_percentile"] <= 10
    check_metrics(r)


def test_valuation_low_negative():
    df = frame(cheap_prices())
    pe = pd.Series(np.linspace(10, 30, 600), index=df.index)
    assert REGISTRY["valuation_low"].evaluate(ctx(df, fundamentals={"pe_ttm": 25.0}, pe_history=pe)) is None
    assert REGISTRY["valuation_low"].evaluate(ctx(frame(np.concatenate([np.full(500, 100.0), np.linspace(100, 150, 100)])))) is None


def test_valuation_low_pe_path_exact_score():
    df = frame(cheap_prices())
    pe = pd.Series(np.linspace(10, 30, 600), index=df.index)
    # 48 of 600 history values are <= pe[47] -> 8th percentile -> gate 92 -> 60 + 2*3 = 66
    r = REGISTRY["valuation_low"].evaluate(ctx(df, fundamentals={"pe_ttm": float(pe.iloc[47])}, pe_history=pe))
    assert r is not None and r.price_only is False
    assert abs(r.metrics["pe_percentile"] - 8.0) < 1e-9
    assert abs(r.score - 66.0) < 1e-9
    assert "lowest 8%" in r.reasons[0]
    # 0th percentile -> gate 100 -> 90, the most any single rule gives
    r0 = REGISTRY["valuation_low"].evaluate(ctx(df, fundamentals={"pe_ttm": 9.0}, pe_history=pe))
    assert r0.score == 90.0


def test_valuation_low_cheap_pe_at_price_high_not_zero():
    df = frame(rising(600))
    pe = pd.Series(np.linspace(10, 30, 600), index=df.index)
    r = REGISTRY["valuation_low"].evaluate(ctx(df, fundamentals={"pe_ttm": 9.0}, pe_history=pe))
    assert r is not None and 60 <= r.score <= 100


def test_valuation_low_negative_pe_is_price_only():
    df = frame(cheap_prices())
    pe = pd.Series(np.linspace(10, 30, 600), index=df.index)
    r = REGISTRY["valuation_low"].evaluate(ctx(df, fundamentals={"pe_ttm": -4.0}, pe_history=pe))
    assert r is not None and r.price_only is True and "pe_percentile" not in r.metrics
    # SMA200 = (100 flat days at 100 + 100 days averaging 80) / 200 = 90; price 60 -> 33.33% below
    assert abs(r.metrics["pct_below_sma200"] - 100 / 3) < 1e-6
    assert abs(r.score - min(90.0, 60 + (r.metrics["cheap_trend"] - 90) * 3)) < 1e-9
    assert "below its 200-day average" in r.reasons[0] and "price-only" in r.reasons[0]


def test_valuation_low_linear_uptrend_is_none():
    assert REGISTRY["valuation_low"].evaluate(ctx(frame(rising(600, 200.0)))) is None


# guards
def test_short_history_returns_none():
    df = frame(dipped(150, 50))
    for d in REGISTRY.values():
        assert d.evaluate(ctx(df, fundamentals=GOOD)) is None


def test_not_xtb_available_skipped():
    for d in REGISTRY.values():
        assert d.evaluate(ctx(frame(dipped()), fundamentals=GOOD, xtb=False)) is None


# tax_free_milestone
def holding(buy_offset_days, value_eur, today):
    lot = Lot(7, today - timedelta(days=buy_offset_days), 10.0, 100.0, "core", 1)
    return Holding(instrument=inst(), qty=10.0, cost_eur=1000.0, value_eur=value_eur,
                   unrealised_eur=value_eur - 1000.0, bucket_tag="core", lots=[lot])


def test_tax_free_milestone_positive():
    today = date(2026, 12, 3)
    res = tax_free_milestone([holding(340, 1200.0, today)], today, {})
    assert len(res) == 1 and res[0].score == 70 and res[0].instrument_id == 7
    assert "tax-free on" in res[0].reasons[0]


def test_tax_free_milestone_negative():
    today = date(2026, 12, 3)
    assert tax_free_milestone([holding(340, 900.0, today)], today, {}) == []  # loss
    assert tax_free_milestone([holding(100, 1200.0, today)], today, {}) == []  # too far
    assert tax_free_milestone([holding(400, 1200.0, today)], today, {}) == []  # already tax-free


# allocation_drift
def test_allocation_drift_positive():
    res = allocation_drift([BucketDrift("world", "World", 60, 52), BucketDrift("tech", "Tech", 15, 16)], {})
    assert len(res) == 1 and res[0].instrument_id is None
    assert abs(res[0].score - (50 + 8 * 5)) < 1e-6
    assert "World" in res[0].reasons[0] and "next deposit" in res[0].reasons[0]


def test_allocation_drift_negative():
    assert allocation_drift([BucketDrift("world", "World", 60, 63)], {}) == []


def test_drift_never_suggests_sell():
    res = allocation_drift([BucketDrift("world", "World", 60, 52), BucketDrift("tech", "Tech", 15, 25)], {})
    assert len(res) == 2
    for r in res:
        assert all("sell" not in s.lower() for s in r.reasons)


def test_non_ucits_etf_never_signals():
    c = ctx(frame(dipped(500, 100)), type_="etf")
    c.instrument.ucits = False
    assert REGISTRY["quality_dip"].evaluate(c) is None
