from __future__ import annotations

from typing import Literal, Protocol

import httpx


class Channel(Protocol):
    key: Literal["pc", "phone"]

    def send(self, title: str, body: str, url: str) -> None: ...


class WindowsToastChannel:
    key: Literal["pc", "phone"] = "pc"

    def send(self, title: str, body: str, url: str) -> None:
        from win11toast import notify  # lazy: Windows-only dependency

        # notify() returns immediately; toast() would block until dismissed and stall the scheduler.
        notify(title, body, on_click=url)


class NtfyChannel:
    key: Literal["pc", "phone"] = "phone"

    def __init__(self, server: str, topic: str):
        self.server = server.rstrip("/")
        self.topic = topic

    def send(self, title: str, body: str, url: str) -> None:
        resp = httpx.post(
            f"{self.server}/{self.topic}",
            content=body.encode("utf-8"),
            headers={"Title": title, "Click": url, "Priority": "default"},
            timeout=10,
        )
        resp.raise_for_status()
