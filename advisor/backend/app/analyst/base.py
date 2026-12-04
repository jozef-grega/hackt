"""Analyst hook: optional commentary on a signal event (LLM-backed analysts plug in here later)."""
from typing import Protocol

from app.models import SignalEvent


class Analyst(Protocol):
    def analyse(self, event: SignalEvent) -> str | None: ...


class NoopAnalyst:
    def analyse(self, event: SignalEvent) -> str | None:
        return None
