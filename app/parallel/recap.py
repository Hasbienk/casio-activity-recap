"""Rekap nilai lomba paralel: chunk -> hitung lokal -> gabung (Session 5).

Setiap proses membaca rentang id miliknya sendiri lewat koneksi database
sendiri, menghitung agregat di Counter lokal (salinan privat, tanpa data
bersama), lalu proses induk menggabungkan hasilnya. Tidak ada variabel
bersama, jadi tidak ada race condition, dan hasilnya identik untuk
berapa pun jumlah proses.
"""
from __future__ import annotations

import time
from collections import Counter, defaultdict
import multiprocessing as mp
from concurrent.futures import ProcessPoolExecutor

from .. import db

SPAWN = mp.get_context("spawn")


def _empty() -> dict:
    return {"count": Counter(), "total": Counter(), "best": {}, "passed": Counter()}


def _recap_range(id_from: int, id_to: int, passing: float) -> dict:
    """Dijalankan di proses anak: agregasi baris scores dengan id di [id_from, id_to)."""
    agg = _empty()
    with db.connect_direct() as c:
        cur = c.cursor(name=f"recap_{id_from}")  # server-side cursor: hemat memori
        cur.itersize = 5000
        cur.execute(
            """
            SELECT s.score, COALESCE(sc.province, '-') AS province,
                   COALESCE(sc.name, '-') AS school
            FROM scores s
            JOIN people p ON p.id = s.person_id
            LEFT JOIN schools sc ON sc.id = p.school_id
            WHERE s.id >= %s AND s.id < %s
            """,
            (id_from, id_to),
        )
        for row in cur:
            score = float(row["score"])
            for key in (("province", row["province"]), ("school", row["school"])):
                agg["count"][key] += 1
                agg["total"][key] += score
                if score > agg["best"].get(key, -1):
                    agg["best"][key] = score
                if score >= passing:
                    agg["passed"][key] += 1
    return agg


def _merge(parts: list[dict]) -> dict:
    total = _empty()
    for part in parts:
        total["count"].update(part["count"])
        total["total"].update(part["total"])
        total["passed"].update(part["passed"])
        for k, v in part["best"].items():
            if v > total["best"].get(k, -1):
                total["best"][k] = v
    return total


def _format(agg: dict, top: int) -> dict:
    out: dict[str, list] = defaultdict(list)
    for (level, name), n in agg["count"].items():
        out[level].append({
            "name": name,
            "participants": n,
            "average": round(agg["total"][(level, name)] / n, 2),
            "best": agg["best"][(level, name)],
            "pass_rate": round(100 * agg["passed"][(level, name)] / n, 1),
        })
    for level in out:
        out[level].sort(key=lambda r: (-r["average"], r["name"]))
    return {"by_province": out.get("province", []),
            "top_schools": out.get("school", [])[:top]}


def run_recap(workers: int = 2, passing: float = 60.0, top: int = 20) -> dict:
    """Rekap seluruh nilai dengan `workers` proses. Mengembalikan hasil + waktu."""
    t0 = time.perf_counter()
    with db.connect_direct() as c:
        bounds = c.execute("SELECT COALESCE(MIN(id), 0) AS lo, COALESCE(MAX(id), 0) + 1 AS hi, "
                           "COUNT(*) AS n FROM scores").fetchone()
    lo, hi, n = bounds["lo"], bounds["hi"], bounds["n"]
    step = max(1, (hi - lo + workers - 1) // workers)
    ranges = [(lo + i * step, min(hi, lo + (i + 1) * step)) for i in range(workers)]
    ranges = [r for r in ranges if r[0] < r[1]] or [(0, 1)]

    if workers == 1:
        parts = [_recap_range(a, b, passing) for a, b in ranges]
    else:
        with ProcessPoolExecutor(max_workers=workers, mp_context=SPAWN) as pool:
            parts = list(pool.map(_recap_range, [a for a, _ in ranges],
                                  [b for _, b in ranges], [passing] * len(ranges)))
    merged = _merge(parts)
    result = _format(merged, top)
    elapsed = time.perf_counter() - t0
    # checksum: bukti hasil identik untuk setiap jumlah worker
    checksum = sum(merged["count"].values()), round(sum(merged["total"].values()), 2)
    return {"workers": workers, "rows": n, "seconds": round(elapsed, 3),
            "checksum": {"rows_counted": checksum[0] // 2, "score_sum": round(checksum[1] / 2, 2)},
            **result}

