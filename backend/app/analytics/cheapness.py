from dataclasses import dataclass

import pandas as pd

from app.analytics.indicators import drawdown_from_high, pct_rank, sma


@dataclass
class CheapnessResult:
    score: float | None
    components: dict[str, float]
    price_only: bool


def cheapness_score(
    prices: pd.Series, pe_history: pd.Series | None, pe_now: float | None
) -> CheapnessResult:
    components: dict[str, float] = {}
    prices = prices.dropna()

    ma = sma(prices, 200)
    if ma is not None:
        ratio = (prices / ma).dropna()
        rank = pct_rank(ratio, ratio.iloc[-1])
        if rank is not None:
            components["trend"] = 100 - rank

    dd = drawdown_from_high(prices)
    if dd is not None:
        components["drawdown"] = min(100.0, dd / 30 * 100)

    if pe_history is not None and pe_now is not None and pe_now > 0:
        pe = pe_history.dropna()
        pe = pe[pe > 0]
        if len(pe) > 1 and (pe.index[-1] - pe.index[0]) >= pd.Timedelta(days=730):
            rank = pct_rank(pe, pe_now)
            if rank is not None:
                components["pe"] = 100 - rank

    score = sum(components.values()) / len(components) if components else None
    return CheapnessResult(score, components, "pe" not in components)
