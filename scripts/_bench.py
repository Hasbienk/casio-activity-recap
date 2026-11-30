"""Helper benchmark: tabel speedup dan perhitungan Amdahl (Session 4-5)."""
from __future__ import annotations

import os
import platform


def machine() -> str:
    return f"{platform.system()} {platform.release()}, {os.cpu_count()} logical core, Python {platform.python_version()}"


def amdahl_f(speedup: float, p: int) -> float | None:
    """f = (1 - 1/S) / (1 - 1/p), bagian yang bisa diparalelkan."""
    if p <= 1 or speedup <= 0:
        return None
    return (1 - 1 / speedup) / (1 - 1 / p)


def report(title: str, rows: list[tuple[int, float]], identical: bool) -> str:
    """rows: [(workers, seconds), ...]; baris pertama harus workers=1."""
    t1 = rows[0][1]
    lines = [f"\n{title}", machine(), "",
             f"{'worker':>6} | {'waktu (s)':>9} | {'speedup':>7} | {'efisiensi':>9} | {'f (Amdahl)':>10}",
             "-" * 56]
    for p, t in rows:
        s = t1 / t
        f = amdahl_f(s, p)
        lines.append(f"{p:>6} | {t:>9.3f} | {s:>6.2f}x | {s / p:>9.2f} | {('%.3f' % f) if f is not None else '-':>10}")
    lines.append("")
    lines.append("Hasil identik di semua run: " + ("YA" if identical else "TIDAK (ada bug!)"))
    if (os.cpu_count() or 1) < max(p for p, _ in rows):
        lines.append(f"Catatan: mesin ini hanya punya {os.cpu_count()} core, jadi worker di atas itu berbagi core.")
    return "\n".join(lines)
