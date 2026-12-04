from datetime import date as date_, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)  # naive UTC, as stored before


class Base(DeclarativeBase):
    pass


class Instrument(Base):
    __tablename__ = "instruments"
    id: Mapped[int] = mapped_column(primary_key=True)
    symbol: Mapped[str] = mapped_column(String, unique=True, index=True)
    yahoo_symbol: Mapped[str] = mapped_column(String)
    stooq_symbol: Mapped[str | None] = mapped_column(String, default=None)
    name: Mapped[str] = mapped_column(String)
    exchange: Mapped[str] = mapped_column(String)
    currency: Mapped[str] = mapped_column(String)
    quote_unit: Mapped[str] = mapped_column(String, default="major")  # 'major' | 'minor'
    type: Mapped[str] = mapped_column(String)  # 'stock' | 'etf'
    domicile: Mapped[str | None] = mapped_column(String, default=None)
    ucits: Mapped[bool] = mapped_column(Boolean, default=False)
    xtb_available: Mapped[bool] = mapped_column(Boolean, default=True)
    accumulating: Mapped[bool | None] = mapped_column(Boolean, default=None)
    ter: Mapped[float | None] = mapped_column(Float, default=None)
    theme: Mapped[str | None] = mapped_column(String, default=None)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    on_watchlist: Mapped[bool] = mapped_column(Boolean, default=False)


class PriceDaily(Base):
    __tablename__ = "prices_daily"
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id"), primary_key=True)
    date: Mapped[date_] = mapped_column(Date, primary_key=True)
    open: Mapped[float | None] = mapped_column(Float)
    high: Mapped[float | None] = mapped_column(Float)
    low: Mapped[float | None] = mapped_column(Float)
    close: Mapped[float] = mapped_column(Float)
    adj_close: Mapped[float | None] = mapped_column(Float)
    volume: Mapped[float | None] = mapped_column(Float)


class FxDaily(Base):
    """eur_rate = units of `currency` per 1 EUR."""

    __tablename__ = "fx_daily"
    currency: Mapped[str] = mapped_column(String, primary_key=True)
    date: Mapped[date_] = mapped_column(Date, primary_key=True)
    eur_rate: Mapped[float] = mapped_column(Float)


class FundamentalSnapshot(Base):
    __tablename__ = "fundamental_snapshots"
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id"), primary_key=True)
    as_of: Mapped[date_] = mapped_column(Date, primary_key=True)
    metrics: Mapped[dict] = mapped_column(JSON, default=dict)


class Bucket(Base):
    __tablename__ = "buckets"
    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String, unique=True)
    name: Mapped[str] = mapped_column(String)
    target_pct: Mapped[float] = mapped_column(Float, default=0)
    preferred_instrument_id: Mapped[int | None] = mapped_column(ForeignKey("instruments.id"), default=None)


class BucketMember(Base):
    __tablename__ = "bucket_members"
    bucket_id: Mapped[int] = mapped_column(ForeignKey("buckets.id"), primary_key=True)
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id"), primary_key=True)


class SignalEvent(Base):
    __tablename__ = "signal_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    detector: Mapped[str] = mapped_column(String)
    instrument_id: Mapped[int | None] = mapped_column(ForeignKey("instruments.id"), default=None)
    date: Mapped[date_] = mapped_column(Date)
    score: Mapped[float] = mapped_column(Float)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String, default="new")  # new|seen|dismissed|acted
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)


class Trade(Base):
    __tablename__ = "trades"
    id: Mapped[int] = mapped_column(primary_key=True)
    date: Mapped[date_] = mapped_column(Date)
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id"))
    side: Mapped[str] = mapped_column(String)  # buy|sell
    qty: Mapped[float] = mapped_column(Float)
    price: Mapped[float] = mapped_column(Float)
    fees: Mapped[float] = mapped_column(Float, default=0)
    # XTB's charge for converting the account's euros into the trade currency, already in EUR.
    fx_fee_eur: Mapped[float] = mapped_column(Float, default=0, server_default="0")
    currency: Mapped[str] = mapped_column(String)
    bucket_tag: Mapped[str] = mapped_column(String, default="core")  # core|opportunity
    signal_event_id: Mapped[int | None] = mapped_column(ForeignKey("signal_events.id"), default=None)
    target_price: Mapped[float | None] = mapped_column(Float, default=None)
    stop_price: Mapped[float | None] = mapped_column(Float, default=None)
    note: Mapped[str | None] = mapped_column(Text, default=None)


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String, primary_key=True)
    value: Mapped[object] = mapped_column(JSON)


class NotificationLog(Base):
    __tablename__ = "notification_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    sent_at: Mapped[datetime] = mapped_column(DateTime, default=_utcnow)
    channel: Mapped[str] = mapped_column(String)
    signal_event_id: Mapped[int | None] = mapped_column(ForeignKey("signal_events.id"), default=None)
    title: Mapped[str] = mapped_column(String)
    ok: Mapped[bool] = mapped_column(Boolean, default=True)
    error: Mapped[str | None] = mapped_column(Text, default=None)


class SourceStatus(Base):
    __tablename__ = "source_status"
    source: Mapped[str] = mapped_column(String, primary_key=True)
    last_success: Mapped[datetime | None] = mapped_column(DateTime, default=None)
    last_failure: Mapped[datetime | None] = mapped_column(DateTime, default=None)
    last_error: Mapped[str | None] = mapped_column(Text, default=None)
