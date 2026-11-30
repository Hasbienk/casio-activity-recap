"""Logika bisnis yang rawan race condition (Session 6).

Setiap fungsi di sini dirancang agar tetap benar walau dipanggil
ribuan kali secara bersamaan dari banyak proses atau server.
"""
from __future__ import annotations

from decimal import Decimal

import psycopg

from . import db
from .worker import queue


class QuotaFull(Exception):
    pass


class AlreadyRegistered(Exception):
    pass


class VersionConflict(Exception):
    def __init__(self, current: dict):
        super().__init__("version conflict")
        self.current = current


# ---------------------------------------------------------------------------
# 1. Kuota pendaftaran: cek dan ambil kursi dalam SATU perintah atomic.
# ---------------------------------------------------------------------------
def register(event_id: int, person_id: int, pool=None) -> dict:
    """Daftarkan peserta. Kuota tidak akan pernah terlampaui.

    Versi salah (race): SELECT seats_left -> if > 0 -> UPDATE seats_left - 1.
    Dua request bisa lolos cek bersamaan. Di sini cek dan kurangi dilakukan
    database dalam satu UPDATE bersyarat, jadi tidak ada celah di antaranya.
    """
    with db.conn(pool) as c:
        with c.transaction():
            try:
                c.execute(
                    "INSERT INTO registrations (event_id, person_id) VALUES (%s, %s)",
                    (event_id, person_id),
                )
            except psycopg.errors.UniqueViolation:
                raise AlreadyRegistered()
            row = c.execute(
                """
                UPDATE events SET seats_left = seats_left - 1
                WHERE id = %s AND (seats_left IS NULL OR seats_left > 0)
                RETURNING seats_left, quota
                """,
                (event_id,),
            ).fetchone()
            if row is None:
                # Kursi habis: batalkan INSERT di atas (rollback transaksi).
                raise QuotaFull()
            return {"event_id": event_id, "person_id": person_id,
                    "seats_left": row["seats_left"], "quota": row["quota"]}


def register_unsafe(event_id: int, person_id: int, pause: float = 0.002, pool=None) -> bool:
    """VERSI SALAH, hanya untuk Lab PDC: cek lalu tulis di dua langkah."""
    import time
    with db.conn(pool) as c:
        row = c.execute("SELECT seats_left FROM events WHERE id = %s", (event_id,)).fetchone()
        if row["seats_left"] is None or row["seats_left"] <= 0:
            return False
        time.sleep(pause)  # misalnya verifikasi data / pembayaran
        c.execute("UPDATE events SET seats_left = %s WHERE id = %s",
                  (row["seats_left"] - 1, event_id))
        c.execute("INSERT INTO registrations (event_id, person_id) VALUES (%s, %s) "
                  "ON CONFLICT DO NOTHING", (event_id, person_id))
        return True


# ---------------------------------------------------------------------------
# 2. Nilai juri: optimistic locking dengan kolom version.
# ---------------------------------------------------------------------------
def save_score(event_id: int, person_id: int, round_: str, score: Decimal,
               judge: str, expected_version: int | None) -> dict:
    """Simpan nilai. Jika juri lain sudah mengubahnya, tolak (409) dan kirim nilai terbaru.

    expected_version=None berarti nilai baru (belum pernah ada).
    """
    with db.conn() as c:
        with c.transaction():
            if expected_version is None:
                row = c.execute(
                    """
                    INSERT INTO scores (event_id, person_id, round, score, judged_by)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (event_id, person_id, round) DO NOTHING
                    RETURNING id, score, version
                    """,
                    (event_id, person_id, round_, score, judge),
                ).fetchone()
                old = None
            else:
                prev = c.execute(
                    "SELECT score FROM scores WHERE event_id=%s AND person_id=%s AND round=%s",
                    (event_id, person_id, round_),
                ).fetchone()
                old = prev["score"] if prev else None
                row = c.execute(
                    """
                    UPDATE scores SET score = %s, version = version + 1,
                                      judged_by = %s, updated_at = now()
                    WHERE event_id = %s AND person_id = %s AND round = %s AND version = %s
                    RETURNING id, score, version
                    """,
                    (score, judge, event_id, person_id, round_, expected_version),
                ).fetchone()
            if row is None:
                current = c.execute(
                    "SELECT score, version, judged_by, updated_at FROM scores "
                    "WHERE event_id=%s AND person_id=%s AND round=%s",
                    (event_id, person_id, round_),
                ).fetchone()
                raise VersionConflict(current or {})
            c.execute(
                "INSERT INTO score_history (score_id, old_score, new_score, version, judged_by) "
                "VALUES (%s, %s, %s, %s, %s)",
                (row["id"], old, row["score"], row["version"], judge),
            )
            # Leaderboard dihitung ulang oleh worker; dedupe_key mencegah
            # 1.000 perubahan nilai menghasilkan 1.000 tugas yang sama.
            queue.enqueue("leaderboard", {"event_id": event_id}, priority=20,
                          dedupe_key=f"leaderboard:{event_id}", conn=c)
            return {"score": str(row["score"]), "version": row["version"]}


# ---------------------------------------------------------------------------
# 3. Counter views: satu UPDATE atomic, tidak ada update yang hilang.
# ---------------------------------------------------------------------------
def increment_views(event_id: int) -> int | None:
    with db.conn() as c:
        row = c.execute(
            "UPDATE events SET views = views + 1 WHERE id = %s RETURNING views", (event_id,)
        ).fetchone()
        return row["views"] if row else None


# ---------------------------------------------------------------------------
# 4. Leaderboard: dihitung di depan dengan window function.
# ---------------------------------------------------------------------------
def rebuild_leaderboard(event_id: int, top_k: int = 500) -> dict:
    with db.conn() as c:
        with c.transaction():
            c.execute("DELETE FROM leaderboard WHERE event_id = %s", (event_id,))
            cur = c.execute(
                """
                INSERT INTO leaderboard (event_id, round, rank, person_id, full_name, school_name, score)
                SELECT event_id, round, rnk, person_id, full_name, school_name, score FROM (
                    SELECT s.event_id, s.round, s.person_id, p.full_name, sc.name AS school_name,
                           s.score,
                           RANK() OVER (PARTITION BY s.round ORDER BY s.score DESC) AS rnk
                    FROM scores s
                    JOIN people p ON p.id = s.person_id
                    LEFT JOIN schools sc ON sc.id = p.school_id
                    WHERE s.event_id = %s
                ) ranked
                WHERE rnk <= %s
                """,
                (event_id, top_k),
            )
            return {"event_id": event_id, "rows": cur.rowcount}


def refresh_teacher_points() -> dict:
    """REFRESH CONCURRENTLY: pembaca tidak diblokir selama penyegaran."""
    with db.connect_direct(autocommit=True) as c:
        c.execute("REFRESH MATERIALIZED VIEW CONCURRENTLY teacher_points_mv")
    return {"refreshed": "teacher_points_mv"}
