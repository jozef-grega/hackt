from collections.abc import Callable, Iterator

from sqlalchemy.orm import Session, sessionmaker

from app.data.sources import PriceSource, YahooPriceSource
from app.db import init_db

_factory: sessionmaker | None = None


def get_session_factory() -> sessionmaker:
    global _factory
    if _factory is None:
        _factory = init_db()
    return _factory


def get_session() -> Iterator[Session]:
    with get_session_factory()() as session:
        yield session


def get_price_source() -> PriceSource:
    return YahooPriceSource()


def _yahoo_info(symbol: str) -> dict:
    try:
        import yfinance as yf

        return dict(yf.Ticker(symbol).info or {})
    except Exception:
        return {}


def get_symbol_info() -> Callable[[str], dict]:
    """Best-effort metadata lookup (quoteType, names, currency); {} when unavailable."""
    return _yahoo_info


def _yahoo_search(query: str) -> list[dict]:
    import yfinance as yf

    return list(yf.Search(query, max_results=20, news_count=0, lists_count=0, raise_errors=True).quotes or [])


def get_symbol_search() -> Callable[[str], list[dict]]:
    """Yahoo Finance name and ticker search; raises when Yahoo can't be reached."""
    return _yahoo_search
