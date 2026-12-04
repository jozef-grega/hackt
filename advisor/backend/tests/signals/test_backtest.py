from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd

from app.db import init_db, set_setting
from app.models import Instrument, PriceDaily, Setting
from app.signals import backtest as bt_mod
from app.signals.backtest import backtest_detector, backtest_summary, cached_backtest
from app.signals.base import SignalResult
from tests.signals.test_detectors import frame, inst


class Spy:
    key = "spy"
    price_based = True

    def __init__(self, fire=lambda n: False):
        self.calls = []
        self.fire = fire

    def evaluate(self, ctx):
        self.calls.append((len(ctx.prices), ctx.prices.index.max()))
        if self.fire(len(ctx.prices)):
            return SignalResult("spy", 7, 1.0, [], {}, None, None, True)
        return None


def test_no_lookahead():
    df = frame(np.linspace(100, 200, 400))
    spy = Spy()
    backtest_detector(spy, df, inst(), {}, step_days=5)
    assert spy.calls
    for n, mx in spy.calls:
        assert mx == df.index[n - 1]  # context ends exactly at the evaluation date
    assert spy.calls[0][0] == 253


def test_cooldown_suppresses_refire():
    df = frame(np.linspace(100, 200, 400))
    res = backtest_detector(Spy(fire=lambda n: True), df, inst(), {}, step_days=1)
    assert res.signals == len(range(252, 400, 14))
    assert res.first_date == df.index[0] and res.last_date == df.index[-1]


def test_hit_rate_on_monotonic_rise_is_100():
    df = frame(np.linspace(100, 300, 600))
    res = backtest_detector(Spy(fire=lambda n: n == 253), df, inst(), {}, step_days=1)
    assert res.signals == 1
    assert res.hit_rate[21] == 1.0 and res.hit_rate[252] == 1.0
    assert res.avg_return[21] > 0


def test_horizon_beyond_data_is_none():
    df = frame(np.linspace(100, 200, 300))
    res = backtest_detector(Spy(fire=lambda n: n == 253), df, inst(), {}, step_days=1)
    assert res.signals == 1
    assert res.hit_rate[21] == 1.0
    assert res.hit_rate[252] is None and res.avg_return[252] is None


def _seed(s):
    i = Instrument(symbol="A", yahoo_symbol="A", name="A", exchange="X", currency="EUR", type="stock")
    s.add(i)
    s.flush()
    for k, d in enumerate(pd.bdate_range("2022-01-03", periods=300)):
        p = 100.0 + k
        s.add(PriceDaily(instrument_id=i.id, date=d.date(), open=p, high=p, low=p, close=p,
                         adj_close=p, volume=1000.0))
    s.commit()


def test_summary_caches_and_force():
    with init_db("sqlite://")() as s:
        _seed(s)
        r1 = backtest_summary(s, "quality_dip")
        row = s.get(Setting, "backtest:quality_dip")
        assert row.value["computed_at"]
        row.value = {**row.value, "result": {**row.value["result"], "signals": 99}}
        s.commit()
        assert backtest_summary(s, "quality_dip").signals == 99  # served from cache
        assert backtest_summary(s, "quality_dip", force=True).signals == r1.signals
        row = s.get(Setting, "backtest:quality_dip")
        stale = (datetime.now(timezone.utc) - timedelta(days=8)).isoformat()
        row.value = {"computed_at": stale, "result": {**row.value["result"], "signals": 99}}
        s.commit()
        assert backtest_summary(s, "quality_dip").signals == r1.signals  # expired -> recompute


def test_summary_uses_detector_params_from_settings(monkeypatch):
    seen = []

    class ParamSpy(Spy):
        def evaluate(self, ctx):
            seen.append(dict(ctx.params))
            return None

    monkeypatch.setitem(bt_mod.REGISTRY, "spy", ParamSpy())
    with init_db("sqlite://")() as s:
        _seed(s)
        set_setting(s, "rsi_oversold", 25)
        s.commit()
        backtest_summary(s, "spy")
    assert seen and all(p["rsi_oversold"] == 25 and p["quality_dip_drawdown_pct"] == 20 for p in seen)


def test_cached_backtest_never_computes():
    with init_db("sqlite://")() as s:
        _seed(s)
        assert cached_backtest(s, "quality_dip") is None
        assert s.get(Setting, "backtest:quality_dip") is None
        r = backtest_summary(s, "quality_dip")
        computed_at, cached = cached_backtest(s, "quality_dip")
        assert cached.signals == r.signals and computed_at.tzinfo is not None
