import io
from datetime import date
from typing import Protocol

import httpx
import pandas as pd

from app.models import Instrument

COLUMNS = ["date", "open", "high", "low", "close", "adj_close", "volume"]


class SourceError(Exception):
    """A price source failed to deliver data."""


class PriceSource(Protocol):
    name: str

    def symbol_for(self, instrument: Instrument) -> str | None: ...

    def fetch_daily(self, symbol: str, start: date | None) -> pd.DataFrame: ...


def _empty() -> pd.DataFrame:
    return pd.DataFrame(columns=COLUMNS)


class YahooPriceSource:
    name = "yahoo"

    def symbol_for(self, instrument: Instrument) -> str | None:
        return instrument.yahoo_symbol

    def fetch_daily(self, symbol: str, start: date | None) -> pd.DataFrame:
        try:
            import yfinance as yf

            ticker = yf.Ticker(symbol)
            if start is None:
                raw = ticker.history(period="max", auto_adjust=False)
            else:
                raw = ticker.history(start=start.isoformat(), auto_adjust=False)
        except Exception as exc:
            raise SourceError(f"yahoo: {exc}") from exc
        if raw is None or raw.empty:
            return _empty()
        df = raw.reset_index()
        df["date"] = pd.to_datetime(df["Date"]).dt.tz_localize(None).dt.date
        df = df.rename(
            columns={"Open": "open", "High": "high", "Low": "low", "Close": "close",
                     "Adj Close": "adj_close", "Volume": "volume"}
        )
        return df[COLUMNS]


class StooqPriceSource:
    name = "stooq"
    URL = "https://stooq.com/q/d/l/?s={sym}&i=d"

    def symbol_for(self, instrument: Instrument) -> str | None:
        """Explicit stooq_symbol, else derived: US listings (USD, no suffix) -> "aapl.us",
        Xetra ".DE" -> "vwce.de". Other venues (e.g. Amsterdam ".AS", London) have no fallback."""
        if instrument.stooq_symbol:
            return instrument.stooq_symbol
        sym = (instrument.yahoo_symbol or "").strip()
        if not sym:
            return None
        if "." not in sym:
            return f"{sym.lower()}.us" if instrument.currency == "USD" else None
        base, suffix = sym.rsplit(".", 1)
        return f"{base.lower()}.de" if suffix.upper() == "DE" else None

    def fetch_daily(self, symbol: str, start: date | None) -> pd.DataFrame:
        try:
            resp = httpx.get(self.URL.format(sym=symbol.lower()), timeout=20.0)
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise SourceError(f"stooq: {exc}") from exc
        return self.parse_csv(resp.text, start)

    @staticmethod
    def parse_csv(text: str, start: date | None) -> pd.DataFrame:
        text = text.strip()
        if not text.lower().startswith("date"):
            return _empty()  # stooq answers "No data" for unknown symbols
        try:
            raw = pd.read_csv(io.StringIO(text))
            df = pd.DataFrame({
                "date": pd.to_datetime(raw["Date"]).dt.date,
                "open": raw["Open"], "high": raw["High"], "low": raw["Low"],
                "close": raw["Close"], "adj_close": raw["Close"],
                "volume": raw["Volume"] if "Volume" in raw else None,
            })
        except (KeyError, ValueError) as exc:
            raise SourceError(f"stooq: bad CSV: {exc}") from exc
        if start is not None:
            df = df[df["date"] >= start]
        return df[COLUMNS].reset_index(drop=True)
