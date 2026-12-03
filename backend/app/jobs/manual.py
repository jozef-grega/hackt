"""On-demand data refresh from the API process: one background daily_update at a time."""
import logging
import threading
from datetime import datetime
from typing import Callable

from sqlalchemy.orm import sessionmaker

log = logging.getLogger("advisor.refresh")

_lock = threading.Lock()
_thread: threading.Thread | None = None


def start_refresh(session_factory: sessionmaker, run: Callable | None = None) -> bool:
    """Start `run` (default: the worker's daily_update) in a daemon thread.
    Returns False, starting nothing, while a previous refresh is still running."""
    global _thread
    if not _lock.acquire(blocking=False):
        return False
    if run is None:
        from app.jobs.worker import daily_update as run

    def target() -> None:
        from app.jobs.worker import TZ
        try:
            run(session_factory, datetime.now(TZ))
        except Exception:
            log.exception("manual refresh failed")
        finally:
            _lock.release()

    _thread = threading.Thread(target=target, name="manual-refresh", daemon=True)
    _thread.start()
    return True


def is_running() -> bool:
    return _lock.locked()


def wait_idle(timeout: float | None = None) -> None:
    if _thread is not None:
        _thread.join(timeout)
