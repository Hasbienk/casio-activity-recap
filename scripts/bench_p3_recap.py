"""Prototipe P3: rekap nilai paralel (chunk -> hitung lokal -> gabung, Session 5).

    python -m scripts.seed --reset --extra 1000000     # sekali saja, isi 1 juta nilai
    python -m scripts.bench_p3_recap --workers 1 2 4 8

Hasil dianggap benar jika checksum (jumlah baris dan total nilai) identik di semua run.
"""
from __future__ import annotations

import argparse
import json

from app.parallel.recap import run_recap
from scripts._bench import report


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, nargs="+", default=[1, 2, 4, 8])
    ap.add_argument("--repeat", type=int, default=1, help="ambil waktu terbaik dari N kali")
    args = ap.parse_args()
    run_recap(workers=1)  # pemanasan cache database
    rows, sums, n = [], set(), 0
    for w in sorted(set([1] + args.workers)):
        best = None
        for _ in range(args.repeat):
            r = run_recap(workers=w)
            best = r if best is None or r["seconds"] < best["seconds"] else best
        sums.add(json.dumps(best["checksum"], sort_keys=True))
        rows.append((w, best["seconds"]))
        n = best["rows"]
        print(f"  {w} worker: {best['seconds']:.3f} s")
    print(report(f"P3 Rekap paralel: {n:,} nilai".replace(",", "."), rows, len(sums) == 1))


if __name__ == "__main__":
    main()
