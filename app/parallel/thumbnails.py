"""Pembuatan thumbnail. Setiap foto independen -> data parallelism (Session 1).

Fungsi di sini murni (tanpa database) agar bisa dijalankan di proses anak
mana pun lewat ProcessPoolExecutor, termasuk di Windows (spawn).
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageOps

SIZES = {"sm": 320, "md": 1024}


def make_thumbnails(src: str, out_dir: str, stem: str) -> dict:
    """Buat thumbnail sm (320 px) dan md (1024 px) dalam format WebP."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)  # foto HP sering tersimpan miring
        if im.mode not in ("RGB", "L"):
            im = im.convert("RGB")
        width, height = im.size
        result = {"width": width, "height": height}
        for name, edge in SIZES.items():
            copy = im.copy()
            copy.thumbnail((edge, edge), Image.Resampling.LANCZOS)
            target = out / f"{stem}_{name}.webp"
            copy.save(target, "WEBP", quality=82, method=4)
            result[name] = target.name
    return result
