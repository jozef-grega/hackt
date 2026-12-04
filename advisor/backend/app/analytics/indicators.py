import math

import pandas as pd


def sma(s: pd.Series, n: int) -> pd.Series | None:
    if len(s) < n:
        return None
    return s.rolling(n).mean()


def rsi(s: pd.Series, n: int = 14) -> pd.Series | None:
    """Wilder RSI (exponential smoothing with alpha=1/n)."""
    if len(s) <= n:
        return None
    delta = s.diff()
    gain = delta.clip(lower=0).iloc[1:]
    loss = (-delta.clip(upper=0)).iloc[1:]
    avg_gain = gain.ewm(alpha=1 / n, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1 / n, adjust=False).mean()
    out = 100 - 100 / (1 + avg_gain / avg_loss)
    out[avg_loss == 0] = 100.0
    return out.reindex(s.index)


def drawdown_from_high(s: pd.Series, window: int = 252) -> float | None:
    tail = s.dropna().iloc[-window:]
    if tail.empty:
        return None
    high = tail.max()
    return float((high - tail.iloc[-1]) / high * 100)


def high_52w(s: pd.Series) -> float | None:
    s = s.dropna()
    if len(s) < 20:
        return None
    return float(s.iloc[-252:].max())


def avg_volume(v: pd.Series, n: int = 50) -> float | None:
    if len(v) < n:
        return None
    return float(v.iloc[-n:].mean())


def pct_rank(series: pd.Series, value: float) -> float | None:
    valid = series.dropna()
    if valid.empty:
        return None
    return float((valid <= value).sum() / len(valid) * 100)


def annual_volatility(s: pd.Series) -> float | None:
    rets = s.pct_change().dropna()
    if len(rets) < 2:
        return None
    return float(rets.std() * math.sqrt(252))


def max_drawdown(s: pd.Series) -> float | None:
    s = s.dropna()
    if s.empty:
        return None
    return float(((s.cummax() - s) / s.cummax()).max() * 100)


def forward_returns(s: pd.Series, idx: int, horizons=(21, 63, 126, 252)) -> dict[int, float | None]:
    out: dict[int, float | None] = {}
    for h in horizons:
        out[h] = float(s.iloc[idx + h] / s.iloc[idx] - 1) if idx + h < len(s) else None
    return out
