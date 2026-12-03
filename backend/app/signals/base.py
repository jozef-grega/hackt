from dataclasses import dataclass, field
from typing import Protocol

import pandas as pd

from app.models import Instrument


@dataclass
class SignalResult:
    detector: str
    instrument_id: int | None  # None for portfolio-level signals (allocation drift)
    score: float
    reasons: list[str]
    metrics: dict
    exit_target: float | None
    stop: float | None
    price_only: bool


@dataclass
class InstrumentContext:
    instrument: Instrument
    prices: pd.DataFrame  # daily, index = date ascending; open/high/low/close/adj_close/volume
    fundamentals: dict | None = None
    pe_history: pd.Series | None = None
    params: dict = field(default_factory=dict)


class Detector(Protocol):
    key: str
    price_based: bool

    def evaluate(self, ctx: InstrumentContext) -> SignalResult | None: ...
