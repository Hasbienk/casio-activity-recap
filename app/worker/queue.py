"""Antrian tugas di PostgreSQL.

Banyak worker (proses atau mesin) bisa mengambil tugas dari tabel yang sama.
`FOR UPDATE SKIP LOCKED` membuat baris yang sedang dikunci worker lain
dilewati, bukan ditunggu, jadi satu tugas tidak pernah dikerjakan dua kali.
"""
from __future__ import annotations

import json
import socket
import os
from typing import Any

from psycopg.types.json import Jsonb

from .. import db

WORKER_NAME = f"{socket.gethostname()}:{os.getpid()}"


def enqueue(kind: str, payload: dict[str, Any] | None = None, *, priority: int = 100,
            dedupe_key: str | None = None, conn=None) -> int | None:
    """Tambah tugas. Jika dedupe_key sudah ada di antrian, tidak dibuat dobel."""
    sql = """
        INSERT INTO jobs (kind, payload, priority, dedupe_key)
        VALUES (%s, %s, %s, %s)
        ON CONFLICT (dedupe_key) WHERE status = 'queued' DO NOTHING
        RETURNING id
    """
    args = (kind, Jsonb(payload or {}), priority, dedupe_key)
    if conn is not None:
        row = conn.execute(sql, args).fetchone()
    else:
        with db.conn() as c:
            row = c.execute(sql, args).fetchone()
    return row["id"] if row else None


def claim(limit: int = 1, kinds: list[str] | None = None) -> list[dict]:
    """Ambil sampai `limit` tugas sekaligus, aman dipanggil banyak worker."""
    kind_filter = "AND kind = ANY(%s)" if kinds else ""
    sql = f"""
        UPDATE jobs SET status = 'running', worker = %s, started_at = now(),
                        attempts = attempts + 1
        WHERE id IN (
            SELECT id FROM jobs
            WHERE status = 'queued' {kind_filter}
            ORDER BY priority, id
            FOR UPDATE SKIP LOCKED
            LIMIT %s
        )
        RETURNING id, kind, payload, attempts
    """
    args: list[Any] = [WORKER_NAME]
    if kinds:
        args.append(kinds)
    args.append(limit)
    with db.conn() as c:
        return list(c.execute(sql, args).fetchall())


def finish(job_id: int, result: dict | None = None) -> None:
    with db.conn() as c:
        c.execute(
            "UPDATE jobs SET status = 'done', finished_at = now(), result = %s WHERE id = %s",
            (Jsonb(result or {}), job_id),
        )


def fail(job_id: int, error: str, *, max_attempts: int = 3) -> None:
    """Gagal: kembalikan ke antrian sampai max_attempts, lalu tandai failed."""
    with db.conn() as c:
        c.execute(
            """
            UPDATE jobs
            SET status = CASE WHEN attempts < %s THEN 'queued' ELSE 'failed' END,
                error = %s, finished_at = now()
            WHERE id = %s
            """,
            (max_attempts, error[:2000], job_id),
        )


def requeue_stale(minutes: int = 10) -> int:
    """Tugas 'running' terlalu lama (worker mati) dikembalikan ke antrian."""
    with db.conn() as c:
        cur = c.execute(
            """
            UPDATE jobs SET status = 'queued', worker = NULL
            WHERE status = 'running' AND started_at < now() - make_interval(mins => %s)
            """,
            (minutes,),
        )
        return cur.rowcount


def get(job_id: int) -> dict | None:
    with db.conn() as c:
        return c.execute("SELECT * FROM jobs WHERE id = %s", (job_id,)).fetchone()


def to_json(row: dict) -> dict:
    out = dict(row)
    for k in ("created_at", "started_at", "finished_at"):
        if out.get(k) is not None:
            out[k] = out[k].isoformat()
    if isinstance(out.get("payload"), str):
        out["payload"] = json.loads(out["payload"])
    return out
