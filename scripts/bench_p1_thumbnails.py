"""Prototipe P1: thumbnail paralel. Satu foto = satu tugas (data parallelism).

    python -m scripts.bench_p1_thumbnails --photos 200 --workers 1 2 4 8

Foto contoh dibuat sintetis dengan seed tetap (3000x2000 px, seperti foto HP).
Hasil dianggap benar jika file thumbnail identik (hash sama) untuk setiap jumlah worker.
"""
from __future__ import annotations

import argparse
import hashlib
import random
import shutil
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image, ImageDraw

from app.parallel.thumbnails import make_thumbnails
from scripts._bench import report


def make_photo(path: Path, seed: int) -> None:
    rng = random.Random(seed)
    im = Image.new("RGB", (3000, 2000), tuple(rng.randint(0, 255) for _ in range(3)))
    d = ImageDraw.Draw(im)
    for _ in range(150):
        x = sorted(rng.randint(0, 3000) for _ in range(2))
        y = sorted(rng.randint(0, 2000) for _ in range(2))
        d.ellipse([x[0], y[0], x[1], y[1]], outline=tuple(rng.randint(0, 255) for _ in range(3)), width=6)
    im.save(path, quality=90)


def digest(folder: Path) -> str:
    h = hashlib.sha256()
    for f in sorted(folder.iterdir()):
        h.update(f.name.encode()); h.update(f.read_bytes())
    return h.hexdigest()


def run(photos: list[Path], out: Path, workers: int) -> float:
    if out.exists():
        shutil.rmtree(out)
    out.mkdir()
    t0 = time.perf_counter()
    if workers == 1:
        for p in photos:
            make_thumbnails(str(p), str(out), p.stem)
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            list(pool.map(make_thumbnails, [str(p) for p in photos], [str(out)] * len(photos),
                          [p.stem for p in photos], chunksize=4))
    return time.perf_counter() - t0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--photos", type=int, default=100)
    ap.add_argument("--workers", type=int, nargs="+", default=[1, 2, 4, 8])
    args = ap.parse_args()
    tmp = Path(tempfile.mkdtemp(prefix="p1_"))
    src = tmp / "src"; src.mkdir()
    print(f"Membuat {args.photos} foto contoh...")
    photos = []
    for i in range(args.photos):
        p = src / f"foto_{i:04d}.jpg"; make_photo(p, seed=i); photos.append(p)
    rows, digests = [], set()
    for w in sorted(set([1] + args.workers)):
        t = run(photos, tmp / "out", w)
        digests.add(digest(tmp / "out"))
        rows.append((w, t))
        print(f"  {w} worker: {t:.2f} s")
    print(report(f"P1 Thumbnail paralel: {args.photos} foto", rows, len(digests) == 1))
    shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
