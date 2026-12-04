import sqlite3

from sqlalchemy import inspect

from app.db import init_db


def test_existing_database_gets_new_columns(tmp_path):
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    # A trades table as the first release created it, without fx_fee_eur, holding a trade.
    con.execute("CREATE TABLE trades (id INTEGER PRIMARY KEY, date DATE, instrument_id INTEGER, side VARCHAR,"
                " qty FLOAT, price FLOAT, fees FLOAT, currency VARCHAR, bucket_tag VARCHAR,"
                " signal_event_id INTEGER, target_price FLOAT, stop_price FLOAT, note TEXT)")
    con.execute("INSERT INTO trades VALUES (1, '2026-01-02', 1, 'buy', 1, 10, 0, 'EUR', 'core', NULL, NULL, NULL, NULL)")
    con.commit()
    con.close()
    factory = init_db(f"sqlite:///{path}")
    engine = factory.kw["bind"]
    assert "fx_fee_eur" in {c["name"] for c in inspect(engine).get_columns("trades")}
    with engine.connect() as conn:
        assert conn.exec_driver_sql("SELECT fx_fee_eur FROM trades").scalar() == 0
    init_db(f"sqlite:///{path}")  # a second start changes nothing
