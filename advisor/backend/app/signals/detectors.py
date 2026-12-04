from dataclasses import dataclass
from datetime import date

import pandas as pd

from app.analytics.cheapness import cheapness_score
from app.analytics.indicators import (
    annual_volatility, avg_volume, drawdown_from_high, high_52w, max_drawdown, rsi, sma,
)
from app.config import DEFAULTS
from app.portfolio.lots import Holding, tax_free_date
from app.signals.base import Detector, InstrumentContext, SignalResult

MIN_ROWS = 252


def _p(params: dict, key: str):
    return params.get(key, DEFAULTS[key])


def _clip(x: float) -> float:
    return float(max(0.0, min(100.0, x)))


# A single rule never scores above this: 100 would claim a certainty no price pattern gives.
MAX_SCORE = 90.0


def _score(x: float) -> float:
    return float(max(0.0, min(MAX_SCORE, x)))


# Past this fall the market is pricing a real problem, not offering a dip: a quality dip is a sound
# company or fund on sale, and sound ones rarely halve.
MAX_DIP_STOCK = 50.0
MAX_DIP_ETF = 35.0
# Deeper than this, a dip stops getting more attractive and starts getting riskier.
DIP_SWEET_SPOT = 35.0
# Short-term target: a partial recovery, not the whole way back to the old high.
DIP_TARGET_GAIN = 0.30
DIP_STOP = 0.85
VALUATION_STEEP_FALL = 45.0


def _price_series(prices: pd.DataFrame) -> pd.Series:
    col = "adj_close" if "adj_close" in prices.columns and prices["adj_close"].notna().any() else "close"
    return prices[col].dropna()


def _usable(ctx: InstrumentContext) -> pd.Series | None:
    """Price series, or None when the instrument is excluded or history is too short."""
    inst = ctx.instrument
    if not inst.xtb_available or (inst.type == "etf" and not inst.ucits):
        return None  # never suggest unavailable or non-UCITS ETFs
    s = _price_series(ctx.prices)
    return s if len(s) >= MIN_ROWS else None


def _base_metrics(s: pd.Series) -> dict:
    return {
        "price": float(s.iloc[-1]),
        "annual_volatility": annual_volatility(s),
        "max_drawdown": max_drawdown(s),
    }


class QualityDip:
    key = "quality_dip"
    price_based = False

    def evaluate(self, ctx: InstrumentContext) -> SignalResult | None:
        s = _usable(ctx)
        if s is None:
            return None
        dd = drawdown_from_high(s)
        threshold = _p(ctx.params, "quality_dip_drawdown_pct")
        etf = ctx.instrument.type == "etf"
        if dd is None or dd < threshold or dd > (MAX_DIP_ETF if etf else MAX_DIP_STOCK):
            return None
        price = float(s.iloc[-1])
        high = high_52w(s)
        metrics = {**_base_metrics(s), "drawdown_pct": dd, "high_52w": high}
        reasons = [f"Down {dd:.0f}% from its 52-week high of {high:.2f}."]
        price_only = False
        penalty = 0.0
        bonus = 0.0
        low = float(s.iloc[-MIN_ROWS:].min())
        if price <= low * 1.03:
            penalty += 10.0
            reasons.append("It's still at its lowest of the year, so the fall may not be over.")
        if ctx.instrument.type == "etf":
            ma = sma(s, 200)
            past = s.index[-MIN_ROWS]
            if ma is None or pd.isna(ma.loc[past]) or not s.loc[past] > ma.loc[past]:
                return None
            reasons.append(
                "A year ago the fund was trading above its 200-day average, "
                "so the long-term trend was intact before the dip."
            )
        else:
            f = ctx.fundamentals or {}
            rg, om, fcf = (f.get(k) for k in ("revenue_growth_yoy", "operating_margin", "free_cash_flow"))
            if None in (rg, om, fcf):
                price_only = True
                penalty += 10.0
                reasons.append("Fundamentals are unavailable, so this is a price-only signal.")
            elif rg > 0 and om > 0 and fcf > 0:
                reasons.append(
                    f"Fundamentals look intact: revenue growth {rg * 100:.1f}% year on year, "
                    f"operating margin {om * 100:.1f}%, positive free cash flow."
                )
                metrics.update(revenue_growth_yoy=rg, operating_margin=om, free_cash_flow=fcf)
                bonus = (5.0 if rg >= 0.10 else 0.0) + (5.0 if om >= 0.15 else 0.0)
            else:
                return None
        # Most attractive from the threshold to the sweet spot, then less so as the fall deepens.
        depth = 2.0 * min(dd - threshold, DIP_SWEET_SPOT - threshold) - 2.0 * max(0.0, dd - DIP_SWEET_SPOT)
        score = _score(50 + depth + bonus - penalty)
        target = min(high, price * (1 + DIP_TARGET_GAIN))
        return SignalResult(self.key, ctx.instrument.id, score, reasons, metrics, target, price * DIP_STOP, price_only)


class TrendBreakout:
    key = "trend_breakout"
    price_based = True

    def evaluate(self, ctx: InstrumentContext) -> SignalResult | None:
        s = _usable(ctx)
        if s is None or "volume" not in ctx.prices.columns:
            return None
        price = float(s.iloc[-1])
        new_high = price >= float(s.iloc[-MIN_ROWS:].max())
        ma50, ma200 = sma(s, 50), sma(s, 200)
        crossed = False
        if ma50 is not None and ma200 is not None:
            diff = (ma50 - ma200).iloc[-6:]
            crossed = bool(((diff.shift(1) <= 0) & (diff > 0)).iloc[1:].any())
        if not (new_high or crossed):
            return None
        vol = ctx.prices["volume"].dropna()
        days = int(_p(ctx.params, "breakout_volume_avg_days"))
        avg = avg_volume(vol.iloc[:-1], days)  # average of the prior days, excluding today
        mult = _p(ctx.params, "breakout_volume_multiple")
        if not avg or vol.iloc[-1] < mult * avg:
            return None
        ratio = float(vol.iloc[-1] / avg)
        score = _score(55 + min(25, (ratio - mult) * 25) + (10 if new_high and crossed else 0))
        reasons = []
        if new_high:
            reasons.append(f"Closed at a new 52-week high of {price:.2f}.")
        if crossed:
            reasons.append("The 50-day average crossed above the 200-day average within the last 5 trading days.")
        reasons.append(f"Volume was {ratio:.1f}x its {days}-day average.")
        metrics = {**_base_metrics(s), "volume_ratio": ratio, "new_52w_high": new_high,
                   "golden_cross": crossed, "sma50": float(ma50.iloc[-1])}
        stop = max(float(ma50.iloc[-1]), price * 0.92)
        return SignalResult(self.key, ctx.instrument.id, score, reasons, metrics, price * 1.15, stop, False)


class OversoldQuality:
    key = "oversold_quality"
    price_based = True

    def evaluate(self, ctx: InstrumentContext) -> SignalResult | None:
        s = _usable(ctx)
        if s is None:
            return None
        r = rsi(s, int(_p(ctx.params, "rsi_period")))
        ma200, ma50 = sma(s, 200), sma(s, 50)
        if r is None or ma200 is None or ma50 is None or pd.isna(r.iloc[-1]):
            return None
        rsi_now, price = float(r.iloc[-1]), float(s.iloc[-1])
        limit = _p(ctx.params, "rsi_oversold")
        if rsi_now >= limit or not price > float(ma200.iloc[-1]):
            return None
        score = _score(60 + (limit - rsi_now) * 2)
        reasons = [
            f"RSI is {rsi_now:.0f}, below {limit}, which marks a short-term oversold reading.",
            f"Price {price:.2f} is still above its 200-day average of {float(ma200.iloc[-1]):.2f}, "
            "so the long-term trend is intact.",
        ]
        metrics = {**_base_metrics(s), "rsi": rsi_now, "sma200": float(ma200.iloc[-1]),
                   "sma50": float(ma50.iloc[-1])}
        return SignalResult(self.key, ctx.instrument.id, score, reasons, metrics,
                            float(ma50.iloc[-1]), float(ma200.iloc[-1]) * 0.97, False)


class ValuationLow:
    key = "valuation_low"
    price_based = False

    def evaluate(self, ctx: InstrumentContext) -> SignalResult | None:
        s = _usable(ctx)
        if s is None:
            return None
        pe_now = (ctx.fundamentals or {}).get("pe_ttm")
        if pe_now is not None and pe_now <= 0:
            pe_now = None  # loss-making: never "cheap"
        hist = ctx.pe_history[ctx.pe_history > 0] if ctx.pe_history is not None else None
        res = cheapness_score(s, hist, pe_now)
        if res.score is None:
            return None
        metrics = {**_base_metrics(s), "cheapness": res.score,
                   **{f"cheap_{k}": v for k, v in res.components.items()}}
        if "pe" in res.components:
            pe_pct = 100 - res.components["pe"]
            if pe_pct > _p(ctx.params, "valuation_low_percentile"):
                return None
            price_only = False
            gate = res.components["pe"]
            metrics.update(pe_now=pe_now, pe_percentile=pe_pct)
            reasons = [f"P/E of {pe_now:.1f} is in the lowest {max(pe_pct, 1):.0f}% of its own history."]
        else:
            trend = res.components.get("trend")
            ma200 = sma(s, 200)
            if trend is None or trend < 90 or ma200 is None or not s.iloc[-1] < ma200.iloc[-1]:
                return None
            price_only = True
            gate = trend
            below = (1 - float(s.iloc[-1] / ma200.iloc[-1])) * 100
            metrics["pct_below_sma200"] = below
            reasons = [f"Price is {below:.1f}% below its 200-day average, among the lowest readings "
                       "in its own history (price-only signal)."]
        score = 60 + (gate - 90) * 3
        dd = drawdown_from_high(s)
        if dd is not None and dd > VALUATION_STEEP_FALL:
            # Cheap mostly because the price collapsed: the market may know something the history doesn't.
            score -= 15
            reasons.append(f"Part of that is a {dd:.0f}% fall from its 52-week high, which can mean real trouble.")
        score = _score(score)
        reasons.append(f"Overall cheapness score is {res.score:.0f}/100.")
        return SignalResult(self.key, ctx.instrument.id, score, reasons, metrics, None, None, price_only)


REGISTRY: dict[str, Detector] = {
    d.key: d for d in (QualityDip(), TrendBreakout(), OversoldQuality(), ValuationLow())
}


def tax_free_milestone(holdings: list[Holding], today: date, params: dict | None = None) -> list[SignalResult]:
    params = params or {}
    window = int(_p(params, "tax_free_approaching_days"))
    out: list[SignalResult] = []
    for h in holdings:
        if h.value_eur is None or h.qty <= 0:
            continue
        unit_value = h.value_eur / h.qty
        for lot in h.lots:
            free_on = tax_free_date(lot.buy_date)
            days = (free_on - today).days
            gain = lot.qty_open * (unit_value - lot.cost_per_unit_eur)
            if gain <= 0 or not 0 < days <= window:
                continue
            out.append(SignalResult(
                "tax_free_milestone", h.instrument.id, 70.0,
                [f"A lot of {h.instrument.symbol} bought on {lot.buy_date.isoformat()} becomes tax-free on "
                 f"{free_on.isoformat()} ({days} days away) and currently shows an unrealised gain."],
                {"buy_date": lot.buy_date.isoformat(), "tax_free_date": free_on.isoformat(),
                 "days_to_tax_free": days, "unrealised_gain_eur": gain, "unit_value_eur": unit_value},
                None, None, False))
    return out


@dataclass
class BucketDrift:
    key: str
    name: str
    target_pct: float
    actual_pct: float


def allocation_drift(buckets: list[BucketDrift], params: dict | None = None) -> list[SignalResult]:
    params = params or {}
    threshold = _p(params, "drift_threshold_pp")
    out: list[SignalResult] = []
    for b in buckets:
        drift = abs(b.actual_pct - b.target_pct)
        if drift < threshold:
            continue
        if b.actual_pct < b.target_pct:
            fix = f"Point your next deposit at {b.name} to close the gap."
        else:
            fix = f"Direct your next deposits to the other buckets until {b.name} drifts back toward target."
        out.append(SignalResult(
            "allocation_drift", None, _clip(50 + drift * 5),
            [f"{b.name} is at {b.actual_pct:.1f}% against a {b.target_pct:.1f}% target, "
             f"{drift:.1f} percentage points off. {fix}"],
            {"bucket": b.key, "target_pct": b.target_pct, "actual_pct": b.actual_pct, "drift_pp": drift},
            None, None, False))
    return out
