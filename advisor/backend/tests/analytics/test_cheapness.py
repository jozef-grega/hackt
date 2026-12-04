import numpy as np
import pandas as pd

from app.analytics.cheapness import cheapness_score


def prices(n, start=100.0, end=100.0):
    return pd.Series(np.linspace(start, end, n), index=pd.date_range("2018-01-01", periods=n, freq="B"))


def test_cheapness_price_only_when_no_pe():
    s = prices(300)
    s.iloc[-1] = 65.0
    r = cheapness_score(s, None, None)
    assert r.price_only is True
    assert set(r.components) == {"trend", "drawdown"}
    assert r.components["drawdown"] == 100.0
    assert r.score == sum(r.components.values()) / 2


def test_cheapness_short_history_uses_available_components():
    s = pd.concat([prices(75, 100, 100), prices(75, 100, 85)]).set_axis(
        pd.date_range("2018-01-01", periods=150, freq="B"))
    r = cheapness_score(s, None, None)
    assert "trend" not in r.components
    assert r.components["drawdown"] == 50.0
    assert r.score == 50.0


def test_cheapness_with_pe_history():
    p = prices(600, 100, 100)
    pe = pd.Series(np.linspace(10, 30, 600), index=p.index)
    r = cheapness_score(p, pe, 12.0)
    assert r.price_only is False
    assert r.components["pe"] > 80
    short = cheapness_score(p, pe.iloc[:100], 12.0)
    assert "pe" not in short.components


def test_cheapness_empty_score_none():
    assert cheapness_score(prices(0), None, None).score is None


def test_negative_pe_gives_no_pe_component():
    p = prices(600, 100, 100)
    pe = pd.Series(np.linspace(10, 30, 600), index=p.index)
    assert "pe" not in cheapness_score(p, pe, -5.0).components
    assert "pe" not in cheapness_score(p, pe, 0.0).components
    neg_hist = pd.Series(np.linspace(-10, -1, 600), index=p.index)
    r = cheapness_score(p, neg_hist, 12.0)
    assert "pe" not in r.components and r.price_only is True
