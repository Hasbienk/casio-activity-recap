"""Koneksi PostgreSQL (psycopg 3 + connection pool) dan migrasi skema."""
from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from . import config

_pool: ConnectionPool | None = None


def get_pool() -> ConnectionPool:
    """Pool dibuat sekali per proses (setiap proses worker punya pool sendiri)."""
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            config.DATABASE_URL,
            min_size=config.DB_POOL_MIN,
            max_size=config.DB_POOL_MAX,
            kwargs={"row_factory": dict_row},
            open=True,
        )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def conn(pool: ConnectionPool | None = None) -> Iterator[psycopg.Connection]:
    """Satu koneksi = satu transaksi. Commit otomatis jika tidak ada error."""
    with (pool or get_pool()).connection() as c:
        yield c


def make_pool(max_size: int) -> ConnectionPool:
    """Pool khusus (misalnya untuk uji beban Lab PDC)."""
    return ConnectionPool(config.DATABASE_URL, min_size=1, max_size=max_size,
                          kwargs={"row_factory": dict_row}, open=True)


def connect_direct(autocommit: bool = False) -> psycopg.Connection:
    """Koneksi tanpa pool, dipakai proses anak multiprocessing."""
    return psycopg.connect(config.DATABASE_URL, row_factory=dict_row, autocommit=autocommit)


def migrate() -> None:
    sql = (Path(__file__).parent / "schema.sql").read_text(encoding="utf-8")
    with connect_direct(autocommit=True) as c:
        c.execute(sql)
        # pg_trgm mempercepat pencarian ILIKE. Tidak wajib: jika host tidak
        # mengizinkan ekstensi, pencarian tetap jalan tanpa index ini.
        try:
            c.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
            c.execute(
                "CREATE INDEX IF NOT EXISTS people_name_trgm ON people "
                "USING gin (full_name gin_trgm_ops)"
            )
            c.execute(
                "CREATE INDEX IF NOT EXISTS events_title_trgm ON events "
                "USING gin (title gin_trgm_ops)"
            )
        except psycopg.Error:
            pass


if __name__ == "__main__":
    migrate()
    print("Skema siap.")
