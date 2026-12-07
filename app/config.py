"""Konfigurasi aplikasi, dibaca dari environment variable (lihat .env.example)."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv() -> None:
    """Baca file .env sederhana (KEY=VALUE) tanpa dependensi tambahan."""
    env_file = BASE_DIR / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


_load_dotenv()


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


# Render dan Heroku memberi URL "postgres://", psycopg butuh "postgresql://"
DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://casio@localhost:5432/casio"
).replace("postgres://", "postgresql://", 1)

ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN", "casio-admin-dev")

MEDIA_ROOT = Path(os.environ.get("MEDIA_ROOT", BASE_DIR / "data" / "media"))
CERT_ROOT = Path(os.environ.get("CERT_ROOT", BASE_DIR / "data" / "certificates"))

# Jumlah proses worker untuk pekerjaan CPU (thumbnail, sertifikat, rekap).
WORKER_PROCESSES = _int("WORKER_PROCESSES", max(1, (os.cpu_count() or 2)))

# 1 = worker berjalan di dalam proses web (cocok untuk hosting gratis
# yang hanya memberi satu service). 0 = jalankan worker terpisah:
#   python -m app.worker.runner
EMBEDDED_WORKER = os.environ.get("EMBEDDED_WORKER", "1") == "1"

# Batasi jenis tugas yang diambil worker ini, dipisah koma (kosong = semua).
# Contoh worker di laptop yang tidak punya akses file server:
#   WORKER_KINDS=recap,leaderboard,teacher_points
WORKER_KINDS = [k.strip() for k in os.environ.get("WORKER_KINDS", "").split(",") if k.strip()]

# Batas koneksi pool database per proses.
DB_POOL_MIN = _int("DB_POOL_MIN", 1)
DB_POOL_MAX = _int("DB_POOL_MAX", 20)

MAX_UPLOAD_MB = _int("MAX_UPLOAD_MB", 15)      # batas per foto
MAX_VIDEO_MB = _int("MAX_VIDEO_MB", 300)       # batas per video

for _p in (MEDIA_ROOT, CERT_ROOT):
    _p.mkdir(parents=True, exist_ok=True)
