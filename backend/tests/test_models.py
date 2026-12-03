from sqlalchemy import text

from app.db import get_setting, init_db, set_setting


def test_init_db_creates_tables_wal(tmp_path):
    maker = init_db(f"sqlite:///{tmp_path / 't.db'}")
    with maker() as s:
        assert s.execute(text("PRAGMA journal_mode")).scalar() == "wal"
        assert s.execute(text("PRAGMA foreign_keys")).scalar() == 1
        tables = {r[0] for r in s.execute(text("select name from sqlite_master where type='table'"))}
    assert {"instruments", "prices_daily", "fx_daily", "trades", "settings", "buckets"} <= tables


def test_get_setting_falls_back_to_default():
    maker = init_db("sqlite://")
    with maker() as s:
        assert get_setting(s, "min_order_eur") == 25
        set_setting(s, "min_order_eur", 50)
        s.commit()
        assert get_setting(s, "min_order_eur") == 50


def test_sqlite_busy_timeout_is_30_seconds(tmp_path):
    f = init_db(f"sqlite:///{tmp_path / 'x.db'}")
    with f() as s:
        assert s.connection().exec_driver_sql("PRAGMA busy_timeout").scalar() == 30000
