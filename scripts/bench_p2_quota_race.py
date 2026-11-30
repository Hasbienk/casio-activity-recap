"""Prototipe P2: race condition pada kuota pendaftaran (Session 6).

    python -m scripts.bench_p2_quota_race --registrants 3000 --quota 100 --runs 5

Versi salah (cek lalu tulis) vs versi benar (satu UPDATE atomic). Butuh database
yang sudah di-seed (python -m scripts.seed).
"""
from __future__ import annotations

import argparse
import uuid
from concurrent.futures import ThreadPoolExecutor

from app import db, services


def one_run(mode: str, ids: list[int], quota: int, concurrency: int) -> dict:
    with db.conn() as c:
        eid = c.execute("INSERT INTO events (slug, title, kind, start_date, quota, seats_left) "
                        "VALUES (%s, 'bench P2', 'program', CURRENT_DATE, %s, %s) RETURNING id",
                        (f"bench-{uuid.uuid4().hex[:8]}", quota, quota)).fetchone()["id"]
    pool = db.make_pool(concurrency + 1)

    def attempt(pid: int) -> None:
        if mode == "unsafe":
            services.register_unsafe(eid, pid, pool=pool)
        else:
            try:
                services.register(eid, pid, pool=pool)
            except (services.QuotaFull, services.AlreadyRegistered):
                pass

    try:
        with ThreadPoolExecutor(max_workers=concurrency) as ex:
            list(ex.map(attempt, ids))
        with db.conn() as c:
            r = c.execute("SELECT seats_left, (SELECT COUNT(*) FROM registrations WHERE event_id=%s) AS n "
                          "FROM events WHERE id=%s", (eid, eid)).fetchone()
            c.execute("DELETE FROM events WHERE id=%s", (eid,))
    finally:
        pool.close()
    return {"registered": r["n"], "seats_left": r["seats_left"]}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--registrants", type=int, default=3000)
    ap.add_argument("--quota", type=int, default=100)
    ap.add_argument("--concurrency", type=int, default=32)
    ap.add_argument("--runs", type=int, default=5)
    args = ap.parse_args()
    with db.conn() as c:
        ids = [r["id"] for r in c.execute("SELECT id FROM people WHERE role='student' ORDER BY id LIMIT %s",
                                          (args.registrants,)).fetchall()]
    print(f"P2 Uji race kuota: {len(ids)} pendaftar, kuota {args.quota}, {args.concurrency} serentak\n")
    print(f"{'mode':>7} | {'run':>3} | {'terdaftar':>9} | {'sisa kursi':>10} | {'kelebihan':>9} | status")
    print("-" * 62)
    all_ok = True
    for mode in ("unsafe", "atomic"):
        for i in range(1, args.runs + 1):
            r = one_run(mode, ids, args.quota, args.concurrency)
            over = max(0, r["registered"] - args.quota)
            ok = r["registered"] == args.quota and r["seats_left"] == 0
            if mode == "atomic":
                all_ok &= ok
            print(f"{mode:>7} | {i:>3} | {r['registered']:>9} | {r['seats_left']:>10} | {over:>9} | "
                  f"{'BENAR' if ok else 'SALAH'}")
    print("\nVersi atomic benar di semua run:", "YA" if all_ok else "TIDAK")
    db.close_pool()


if __name__ == "__main__":
    main()
