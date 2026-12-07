"""Pemrosesan video kegiatan. Satu video = satu tugas di pool proses (data parallelism).

Setiap video dari HP panitia biasanya besar (1080p atau 4K, puluhan sampai ratusan MB) dan
formatnya macam-macam (MOV dari iPhone, MP4 HEVC, WebM). Supaya bisa diputar di semua
browser dan HP dengan ringan, worker:
  1. membaca durasi dan ukuran asli (ffprobe),
  2. mengubahnya menjadi MP4 H.264 maksimal 720p dengan faststart (bisa langsung diputar
     sebelum selesai diunduh),
  3. mengambil satu frame sebagai poster, lalu membuat thumbnail WebP seperti foto.

ffmpeg dibatasi 1 thread per video (-threads 1). Paralelismenya ada di tingkat video:
N proses worker = N video diproses bersamaan, mirip pembagian kerja di MPI.
Fungsi ini murni (tanpa database) supaya bisa jalan di proses anak mana pun.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from .thumbnails import make_thumbnails

MAX_HEIGHT = 720


def ffmpeg_available() -> bool:
    return bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def probe(src: str) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height:format=duration", "-of", "json", src],
        capture_output=True, text=True, check=True, timeout=60).stdout
    info = json.loads(out)
    stream = (info.get("streams") or [{}])[0]
    return {"width": int(stream.get("width") or 0), "height": int(stream.get("height") or 0),
            "duration": float(info.get("format", {}).get("duration") or 0)}


def process_video(src: str, video_dir: str, thumb_dir: str, stem: str) -> dict:
    """Transcode ke MP4 720p + poster. Mengembalikan metadata untuk disimpan di tabel media."""
    meta = probe(src)
    out_dir = Path(video_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / f"{stem}.mp4"
    scale = f"scale=-2:'min({MAX_HEIGHT},ih)'"
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", src, "-threads", "1",
         "-vf", scale, "-c:v", "libx264", "-preset", "veryfast", "-crf", "26",
         "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
         str(target)],
        check=True, timeout=1800, capture_output=True)
    # Poster: frame di 10% durasi (hindari layar hitam di detik pertama).
    at = max(0.0, min(meta["duration"] * 0.1, 5.0))
    with tempfile.TemporaryDirectory() as tmp:
        frame = Path(tmp) / "poster.jpg"
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-ss", f"{at:.2f}", "-i", str(target),
             "-frames:v", "1", "-q:v", "3", str(frame)],
            check=True, timeout=120, capture_output=True)
        thumbs = make_thumbnails(str(frame), thumb_dir, stem)
    out_meta = probe(str(target))
    return {"kind": "video", "video": target.name, "duration": round(meta["duration"], 2),
            "width": out_meta["width"], "height": out_meta["height"],
            "sm": thumbs["sm"], "md": thumbs["md"], "bytes": target.stat().st_size}
