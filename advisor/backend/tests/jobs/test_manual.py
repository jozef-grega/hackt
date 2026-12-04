import threading

from app.jobs import manual


def test_only_one_background_refresh_at_a_time():
    started, release, done = threading.Event(), threading.Event(), threading.Event()

    def slow(session_factory, now):
        started.set()
        release.wait(5)
        done.set()

    assert manual.start_refresh("factory", run=slow) is True
    assert started.wait(5)
    assert manual.is_running() is True
    assert manual.start_refresh("factory", run=slow) is False  # guarded
    release.set()
    assert done.wait(5)
    manual.wait_idle(5)
    assert manual.is_running() is False
    assert manual.start_refresh("factory", run=lambda f, now: None) is True
    manual.wait_idle(5)


def test_failed_refresh_releases_the_guard():
    def boom(session_factory, now):
        raise RuntimeError("x")

    assert manual.start_refresh("factory", run=boom) is True
    manual.wait_idle(5)
    assert manual.is_running() is False
