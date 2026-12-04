import io
from datetime import date, datetime, timedelta, timezone
from typing import Protocol

import httpx
import pandas as pd
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.data.sources import SourceError
from app.models import FxDaily, Instrument, SourceStatus

FX_COLUMNS = ["currency", "date", "eur_rate"]
GBP_ALIASES = {"GBP", "GBp", "GBX"}


class FxMissing(Exception):
    """No FX rate available on or before the requested date."""

    def __init__(self, currency: str, on: date):
        self.currency, self.on = currency, on
        super().__init__(f"no {currency} rate on or before {on}")

    @property
    def note(self) -> str:
        return f"missing FX rate for {self.currency} on {self.on.isoformat()}"


class FxSource(Protocol):
    name: str

    def fetch(self, start: date | None) -> pd.DataFrame: ...


class EcbFxSource:
    name = "ecb"
    URL = "https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A?format=csvdata"

    def fetch(self, start: date | None) -> pd.DataFrame:
        url = self.URL + (f"&startPeriod={start.isoformat()}" if start else "")
        try:
            resp = httpx.get(url, timeout=30.0)
            if resp.status_code == 404 and start is not None:
                # ECB answers 404 when startPeriod is past the latest published day (weekend/holiday).
                return pd.DataFrame(columns=FX_COLUMNS)
            resp.raise_for_status()
            return self.parse_csv(resp.text, start)
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            raise SourceError(f"ecb: {exc}") from exc

    @staticmethod
    def parse_csv(text: str, start: date | None) -> pd.DataFrame:
        if not text.strip():
            return pd.DataFrame(columns=FX_COLUMNS)
        raw = pd.read_csv(io.StringIO(text))
        df = pd.DataFrame({
            "currency": raw["CURRENCY"],
            "date": pd.to_datetime(raw["TIME_PERIOD"]).dt.date,
            "eur_rate": pd.to_numeric(raw["OBS_VALUE"], errors="coerce"),
        }).dropna(subset=["eur_rate"])
        if start is not None:
            df = df[df["date"] >= start]
        return df.reset_index(drop=True)[FX_COLUMNS]


def refresh_fx(session: Session, source: FxSource) -> int:
    """Incrementally fetch and upsert FX rates. Never raises; returns rows added."""
    now = datetime.now(timezone.utc)
    last = session.scalar(select(func.max(FxDaily.date)))
    start = last + timedelta(days=1) if last else None
    status = session.get(SourceStatus, source.name)
    if status is None:
        status = SourceStatus(source=source.name)
        session.add(status)
    try:
        df = source.fetch(start)
    except SourceError as exc:
        status.last_failure, status.last_error = now, str(exc)
        session.commit()
        return 0
    added = 0
    for rec in df.to_dict("records"):
        day = pd.Timestamp(rec["date"]).date()
        row = session.get(FxDaily, (rec["currency"], day))
        if row is None:
            session.add(FxDaily(currency=rec["currency"], date=day, eur_rate=float(rec["eur_rate"])))
            added += 1
        else:
            row.eur_rate = float(rec["eur_rate"])
    status.last_success = now
    session.commit()
    return added


def normalise_quote(price: float, instrument: Instrument) -> float:
    return price / 100.0 if instrument.quote_unit == "minor" else price


def to_eur(session: Session, amount: float, currency: str, on: date) -> float:
    if currency == "EUR":
        return amount
    code = "GBP" if currency in GBP_ALIASES else currency
    rate = session.scalar(
        select(FxDaily.eur_rate)
        .where(FxDaily.currency == code, FxDaily.date <= on)
        .order_by(FxDaily.date.desc())
        .limit(1)
    )
    if rate is None:
        raise FxMissing(code, on)
    return amount / rate
