from datetime import date

from sqlalchemy.orm import Session

from app.data.sources import SourceError
from app.models import FundamentalSnapshot, Instrument

METRIC_KEYS = ("pe_ttm", "revenue_growth_yoy", "gross_margin", "operating_margin", "free_cash_flow", "market_cap")
# Future extension: enrich US stocks from SEC EDGAR companyfacts.


def yahoo_fundamentals(instrument: Instrument) -> dict:
    try:
        import yfinance as yf

        t = yf.Ticker(instrument.yahoo_symbol)
        info = t.info or {}
        out = {
            "pe_ttm": info.get("trailingPE"),
            "gross_margin": info.get("grossMargins"),
            "operating_margin": info.get("operatingMargins"),
            "free_cash_flow": info.get("freeCashflow"),
            "market_cap": info.get("marketCap"),
            "revenue_growth_yoy": info.get("revenueGrowth"),
        }
        if out["revenue_growth_yoy"] is None and "Total Revenue" in t.financials.index:
            rev = t.financials.loc["Total Revenue"].dropna()
            if len(rev) >= 2:
                out["revenue_growth_yoy"] = float(rev.iloc[0] / rev.iloc[1] - 1)
        return out
    except Exception as exc:  # network / parsing failures
        raise SourceError(f"yahoo fundamentals failed for {instrument.yahoo_symbol}: {exc}") from exc


def refresh_fundamentals(session: Session, instrument: Instrument, fetcher=yahoo_fundamentals) -> None:
    if instrument.type == "etf":
        return
    raw = fetcher(instrument)
    metrics = {k: raw.get(k) for k in METRIC_KEYS}
    today = date.today()
    snap = session.get(FundamentalSnapshot, (instrument.id, today))
    if snap is None:
        session.add(FundamentalSnapshot(instrument_id=instrument.id, as_of=today, metrics=metrics))
    else:
        snap.metrics = metrics
    session.commit()
