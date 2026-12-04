import numpy as np
import pandas as pd

from app.analytics.indicators import (
    annual_volatility,
    avg_volume,
    drawdown_from_high,
    forward_returns,
    high_52w,
    max_drawdown,
    pct_rank,
    rsi,
    sma,
)

PRICES = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08,
          45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64]


def series(values):
    return pd.Series(values, index=pd.date_range("2020-01-01", periods=len(values), freq="B"), dtype=float)


def reference_rsi(values, n=14):
    """Independent Wilder recursion in plain Python, seeded from the first diff."""
    avg_gain = avg_loss = None
    for prev, cur in zip(values, values[1:]):
        d = cur - prev
        g, loss = max(d, 0.0), max(-d, 0.0)
        if avg_gain is None:
            avg_gain, avg_loss = g, loss
        else:
            avg_gain = (avg_gain * (n - 1) + g) / n
            avg_loss = (avg_loss * (n - 1) + loss) / n
    return 100 - 100 / (1 + avg_gain / avg_loss)


def test_rsi_matches_reference():
    out = rsi(series(PRICES), 14)
    assert round(out.iloc[-1], 2) == round(reference_rsi(PRICES, 14), 2)


def test_sma_values_and_short_history_returns_none_for_200():
    s = series(range(1, 11))
    assert sma(s, 5).iloc[-1] == 8.0
    assert sma(series(range(150)), 200) is None


def test_drawdown_from_high():
    assert drawdown_from_high(series([50, 100, 90, 75])) == 25.0
    assert drawdown_from_high(series([])) is None


def test_high_52w():
    assert high_52w(series(range(10))) is None
    assert high_52w(series(list(range(300)))) == 299
    assert high_52w(series([5.0] * 19 + [9.0])) == 9.0


def test_pct_rank_bounds():
    s = pd.Series([1.0, 2.0, 3.0, 4.0, np.nan])
    assert pct_rank(s, 0.5) == 0.0
    assert pct_rank(s, 4.0) == 100.0
    assert pct_rank(s, 2.0) == 50.0
    assert pct_rank(pd.Series([np.nan]), 1.0) is None


def test_avg_volume_vol_maxdd_forward_returns():
    assert avg_volume(series([1, 2, 3]), 50) is None
    assert avg_volume(series([1, 2, 3]), 2) == 2.5
    assert annual_volatility(series([1.0])) is None
    assert annual_volatility(series([100, 101, 99, 102, 100])) > 0
    assert max_drawdown(series([100, 50, 75])) == 50.0
    fr = forward_returns(series([100, 110, 121]), 0, horizons=(1, 2, 3))
    assert round(fr[1], 6) == 0.1 and round(fr[2], 6) == 0.21 and fr[3] is None
