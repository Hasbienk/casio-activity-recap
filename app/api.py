"""REST API CASIO Activity Recap."""
from __future__ import annotations

import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import config, db, services
from .worker import queue

router = APIRouter(prefix="/api")

ALLOWED_IMAGES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}

# Nama siswa tanpa persetujuan orang tua ditampilkan sebagai inisial (UU PDP Pasal 25).
DISPLAY_NAME = """
    CASE WHEN p.role = 'student' AND NOT p.guardian_consent
         THEN regexp_replace(p.full_name, '(\\S)\\S*', '\\1.', 'g')
         ELSE p.full_name END
"""


def require_admin(x_admin_token: str | None = Header(default=None)) -> None:
    if x_admin_token != config.ADMIN_TOKEN:
        raise HTTPException(401, "Token admin salah atau tidak ada (header X-Admin-Token).")


def _iso(row: dict) -> dict:
    return {k: (v.isoformat() if hasattr(v, "isoformat") else
                float(v) if isinstance(v, Decimal) else v) for k, v in row.items()}


def _event_or_404(event_id: int) -> None:
    with db.conn() as c:
        if not c.execute("SELECT 1 FROM events WHERE id=%s", (event_id,)).fetchone():
            raise HTTPException(404, "Kegiatan tidak ditemukan.")


def is_admin(x_admin_token: str | None = Header(default=None)) -> bool:
    return x_admin_token == config.ADMIN_TOKEN


# ---------------------------------------------------------------- umum
@router.get("/health")
def health():
    with db.conn() as c:
        c.execute("SELECT 1")
    return {"ok": True, "worker_processes": config.WORKER_PROCESSES,
            "embedded_worker": config.EMBEDDED_WORKER}


@router.get("/stats")
def stats():
    with db.conn() as c:
        counts = c.execute(
            """
            SELECT (SELECT COUNT(*) FROM events) AS events,
                   (SELECT COUNT(*) FROM events WHERE kind='training') AS trainings,
                   (SELECT COUNT(*) FROM events WHERE kind='competition') AS competitions,
                   (SELECT COUNT(*) FROM schools) AS schools,
                   (SELECT COUNT(*) FROM people WHERE role='teacher') AS teachers,
                   (SELECT COUNT(*) FROM people WHERE role='student') AS students,
                   (SELECT COUNT(*) FROM scores) AS scores,
                   (SELECT COUNT(*) FROM media) AS media,
                   (SELECT COUNT(*) FROM certificates) AS certificates
            """
        ).fetchone()
        jobs = c.execute("SELECT status, COUNT(*) AS n FROM jobs GROUP BY status").fetchall()
        provinces = c.execute(
            "SELECT province, COUNT(*) AS n FROM events WHERE province IS NOT NULL "
            "GROUP BY province ORDER BY n DESC").fetchall()
    return {**counts, "jobs": {r["status"]: r["n"] for r in jobs}, "provinces": provinces}


@router.get("/insights")
def insights(event_id: int | None = None):
    """Data untuk dashboard: linimasa kegiatan, sebaran provinsi, dan distribusi nilai."""
    with db.conn() as c:
        timeline = c.execute(
            """
            SELECT id, title, kind, start_date, province, reported_participants AS reported,
                   (SELECT COUNT(DISTINCT person_id) FROM scores s WHERE s.event_id=e.id) AS scored,
                   (SELECT COUNT(*) FROM registrations r WHERE r.event_id=e.id) AS registered
            FROM events e WHERE slug NOT IN ('simulasi-nasional', 'prism-2026-pendaftaran')
            ORDER BY start_date
            """).fetchall()
        provinces = c.execute(
            """
            SELECT province, COUNT(*) AS events, COALESCE(SUM(reported_participants), 0) AS reported,
                   COUNT(*) FILTER (WHERE kind='training') AS trainings,
                   COUNT(*) FILTER (WHERE kind='competition') AS competitions
            FROM events WHERE province IS NOT NULL AND slug NOT IN ('simulasi-nasional', 'prism-2026-pendaftaran')
            GROUP BY province ORDER BY reported DESC
            """).fetchall()
        if event_id is None:
            row = c.execute("SELECT id FROM events WHERE slug='prism-2025-penyisihan'").fetchone()
            event_id = row["id"] if row else None
        hist, meta = [], None
        if event_id is not None:
            meta = c.execute("SELECT id, title FROM events WHERE id=%s", (event_id,)).fetchone()
            hist = c.execute(
                """
                SELECT LEAST(width_bucket(score, 0, 100, 10), 10) AS bucket, COUNT(*) AS n
                FROM scores WHERE event_id=%s AND round = (
                    SELECT round FROM scores WHERE event_id=%s GROUP BY round ORDER BY COUNT(*) DESC LIMIT 1)
                GROUP BY 1 ORDER BY 1
                """, (event_id, event_id)).fetchall()
        totals = c.execute(
            """
            SELECT COALESCE(SUM(reported_participants) FILTER (WHERE kind='training'), 0) AS teachers_trained,
                   COALESCE(SUM(reported_participants) FILTER (WHERE kind='competition' AND slug NOT LIKE '%%final%%'), 0) AS students_competed,
                   COUNT(DISTINCT province) AS provinces,
                   MIN(start_date) AS since
            FROM events WHERE slug NOT IN ('simulasi-nasional', 'prism-2026-pendaftaran')
            """).fetchone()
    counts = {r["bucket"]: r["n"] for r in hist}
    return {
        "timeline": [_iso(r) for r in timeline],
        "provinces": provinces,
        "histogram": {"event": meta, "buckets": [{"from": (b - 1) * 10, "to": b * 10, "n": counts.get(b, 0)}
                                                  for b in range(1, 11)]},
        "totals": _iso(totals),
    }


# ---------------------------------------------------------------- kegiatan
class EventIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    kind: str = Field(pattern="^(training|competition|program)$")
    start_date: date
    end_date: date | None = None
    location: str | None = None
    province: str | None = None
    description: str | None = None
    source_url: str | None = None
    quota: int | None = Field(default=None, ge=0)


@router.get("/events")
def list_events(kind: str | None = None, q: str | None = None, province: str | None = None,
                limit: int = Query(50, le=200), offset: int = 0):
    where, args = ["TRUE"], []
    if kind:
        where.append("kind = %s"); args.append(kind)
    if province:
        where.append("province = %s"); args.append(province)
    if q:
        where.append("(title ILIKE %s OR location ILIKE %s)"); args += [f"%{q}%", f"%{q}%"]
    with db.conn() as c:
        rows = c.execute(
            f"""
            SELECT e.*, (SELECT m.thumb_md FROM media m WHERE m.event_id=e.id AND m.status='ready' ORDER BY m.id LIMIT 1) AS cover_thumb, (SELECT COUNT(*) FROM media m WHERE m.event_id=e.id AND m.status='ready') AS photos,
                   (SELECT COUNT(*) FROM registrations r WHERE r.event_id=e.id) AS registered,
                   (SELECT COUNT(DISTINCT person_id) FROM scores s WHERE s.event_id=e.id) AS scored
            FROM events e WHERE {' AND '.join(where)}
            ORDER BY start_date DESC LIMIT %s OFFSET %s
            """, args + [limit, offset]).fetchall()
    return [_iso(r) for r in rows]


@router.get("/events/{event_id}")
def get_event(event_id: int):
    views = services.increment_views(event_id)  # counter atomic
    if views is None:
        raise HTTPException(404, "Kegiatan tidak ditemukan.")
    with db.conn() as c:
        ev = c.execute(
            """
            SELECT e.*, (SELECT m.thumb_md FROM media m WHERE m.event_id=e.id AND m.status='ready' ORDER BY m.id LIMIT 1) AS cover_thumb, (SELECT COUNT(*) FROM registrations r WHERE r.event_id=e.id) AS registered,
                   (SELECT COUNT(DISTINCT person_id) FROM scores s WHERE s.event_id=e.id) AS scored,
                   (SELECT array_agg(DISTINCT round) FROM scores s WHERE s.event_id=e.id) AS rounds,
                   (SELECT COUNT(*) FROM certificates ct WHERE ct.event_id=e.id) AS certificates
            FROM events e WHERE e.id=%s
            """, (event_id,)).fetchone()
    return _iso(ev)


@router.post("/events", dependencies=[Depends(require_admin)], status_code=201)
def create_event(ev: EventIn):
    slug = f"{ev.start_date.isoformat()}-{uuid.uuid4().hex[:6]}"
    with db.conn() as c:
        row = c.execute(
            """
            INSERT INTO events (slug, title, kind, start_date, end_date, location, province,
                                description, source_url, quota, seats_left)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *
            """,
            (slug, ev.title, ev.kind, ev.start_date, ev.end_date, ev.location, ev.province,
             ev.description, ev.source_url, ev.quota, ev.quota)).fetchone()
    return _iso(row)


# ---------------------------------------------------------------- pendaftaran (kuota atomic)
class RegisterIn(BaseModel):
    person_id: int


@router.post("/events/{event_id}/register", status_code=201)
def register(event_id: int, body: RegisterIn):
    try:
        return services.register(event_id, body.person_id)
    except services.QuotaFull:
        raise HTTPException(409, "Kuota sudah penuh.")
    except services.AlreadyRegistered:
        raise HTTPException(409, "Peserta sudah terdaftar.")


# ---------------------------------------------------------------- nilai (optimistic locking)
class ScoreIn(BaseModel):
    person_id: int
    round: str = Field(default="final", max_length=40)
    score: Decimal = Field(ge=0, le=100)
    judge: str = Field(min_length=1, max_length=80)
    expected_version: int | None = None


@router.post("/events/{event_id}/scores", dependencies=[Depends(require_admin)])
def save_score(event_id: int, body: ScoreIn):
    try:
        return services.save_score(event_id, body.person_id, body.round, body.score,
                                   body.judge, body.expected_version)
    except services.VersionConflict as conflict:
        raise HTTPException(409, {"message": "Nilai sudah diubah juri lain. Muat ulang dulu.",
                                  "current": _iso(conflict.current) if conflict.current else None})


@router.get("/events/{event_id}/scores/{person_id}")
def get_score(event_id: int, person_id: int, round: str = "final"):
    with db.conn() as c:
        row = c.execute("SELECT score, version, judged_by, updated_at FROM scores "
                        "WHERE event_id=%s AND person_id=%s AND round=%s",
                        (event_id, person_id, round)).fetchone()
    return _iso(row) if row else {"score": None, "version": None}


@router.get("/events/{event_id}/leaderboard")
def leaderboard(event_id: int, round: str = "final", limit: int = Query(20, le=500)):
    with db.conn() as c:
        rows = c.execute(
            f"""
            SELECT l.rank, l.person_id, {DISPLAY_NAME} AS name, l.school_name, l.score, l.computed_at
            FROM leaderboard l JOIN people p ON p.id = l.person_id
            WHERE l.event_id=%s AND l.round=%s ORDER BY l.rank, l.person_id LIMIT %s
            """, (event_id, round, limit)).fetchall()
    return [_iso(r) for r in rows]


@router.post("/events/{event_id}/leaderboard/rebuild", dependencies=[Depends(require_admin)], status_code=202)
def rebuild_leaderboard(event_id: int):
    job = queue.enqueue("leaderboard", {"event_id": event_id}, priority=20,
                        dedupe_key=f"leaderboard:{event_id}")
    return {"job_id": job}


@router.get("/events/{event_id}/participants")
def participants(event_id: int, limit: int = Query(100, le=1000)):
    with db.conn() as c:
        rows = c.execute(
            f"""
            SELECT p.id, {DISPLAY_NAME} AS name, p.role, p.grade, s.name AS school
            FROM registrations r JOIN people p ON p.id=r.person_id
            LEFT JOIN schools s ON s.id=p.school_id
            WHERE r.event_id=%s ORDER BY r.id LIMIT %s
            """, (event_id, limit)).fetchall()
    return rows


# ---------------------------------------------------------------- media (antrian + worker paralel)
ALLOWED_VIDEOS = {"video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
                  "video/x-matroska": "mkv", "video/3gpp": "3gp"}


async def _save_uploads(files: list[UploadFile], event_id: int | None) -> dict:
    """Simpan file ke disk sepotong-sepotong (video bisa ratusan MB, jangan ditampung di RAM),
    lalu masukkan satu tugas per file ke antrean. Server langsung menjawab 202."""
    original = config.MEDIA_ROOT / "original"
    original.mkdir(parents=True, exist_ok=True)
    accepted, rejected = [], []
    for f in files:
        ctype = (f.content_type or "").lower()
        kind = "image" if ctype in ALLOWED_IMAGES else "video" if ctype in ALLOWED_VIDEOS else None
        if kind is None:
            rejected.append({"file": f.filename, "reason": "Format tidak didukung. Pakai JPG, PNG, WebP, MP4, MOV, atau WebM."})
            continue
        limit = (config.MAX_UPLOAD_MB if kind == "image" else config.MAX_VIDEO_MB) * 1024 * 1024
        stored = f"{uuid.uuid4().hex}.{(ALLOWED_IMAGES | ALLOWED_VIDEOS)[ctype]}"
        path, size = original / stored, 0
        with path.open("wb") as out:
            while chunk := await f.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    break
                out.write(chunk)
        if size > limit:
            path.unlink(missing_ok=True)
            mb = limit // (1024 * 1024)
            rejected.append({"file": f.filename, "reason": f"Ukuran melebihi {mb} MB."})
            continue
        with db.conn() as c:
            row = c.execute(
                "INSERT INTO media (event_id, filename, stored_name, mime, size_bytes, kind) "
                "VALUES (%s,%s,%s,%s,%s,%s) RETURNING id",
                (event_id, f.filename, stored, ctype, size, kind)).fetchone()
            queue.enqueue("thumbnail" if kind == "image" else "video",
                          {"media_id": row["id"], "stored_name": stored},
                          priority=10 if kind == "image" else 20, conn=c)
        accepted.append({"id": row["id"], "kind": kind, "file": f.filename})
    return {"accepted": accepted, "rejected": rejected,
            "message": "File diterima. Foto dan video diproses paralel di latar."}


@router.post("/events/{event_id}/media", dependencies=[Depends(require_admin)], status_code=202)
async def upload_media(event_id: int, files: list[UploadFile] = File(...)):
    """Unggah foto/video ke galeri kegiatan."""
    _event_or_404(event_id)
    return await _save_uploads(files, event_id)


@router.post("/media", dependencies=[Depends(require_admin)], status_code=202)
async def upload_media_any(files: list[UploadFile] = File(...), event_id: int | None = Form(default=None)):
    """Unggah foto/video untuk story (boleh tanpa kegiatan)."""
    if event_id is not None:
        _event_or_404(event_id)
    return await _save_uploads(files, event_id)


MEDIA_COLS = ("id, kind, filename, status, width, height, thumb_sm, thumb_md, video_file, "
              "duration_s, created_at")


@router.get("/media/{media_id}")
def get_media(media_id: int):
    with db.conn() as c:
        row = c.execute(f"SELECT {MEDIA_COLS} FROM media WHERE id=%s", (media_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Media tidak ditemukan.")
    return _iso(row)


# ---------------------------------------------------------------- story kegiatan
class StoryIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    body: str = Field(default="", max_length=20000)
    event_id: int | None = None
    author: str | None = Field(default=None, max_length=120)
    status: str = Field(default="published", pattern="^(draft|published)$")
    media_ids: list[int] = Field(default_factory=list, max_length=60)


class StoryPatch(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    body: str | None = Field(default=None, max_length=20000)
    event_id: int | None = None
    status: str | None = Field(default=None, pattern="^(draft|published)$")
    media_ids: list[int] | None = Field(default=None, max_length=60)
    expected_version: int = Field(ge=1)


STORY_LIST_SQL = r"""
    SELECT s.id, s.title, s.author, s.status, s.views, s.version, s.event_id, s.published_at, s.created_at,
           left(regexp_replace(s.body, '\s+', ' ', 'g'), 220) AS excerpt,
           e.title AS event_title, e.kind AS event_kind,
           cover.thumb_md AS cover_thumb, cover.kind AS cover_kind,
           (SELECT COUNT(*) FROM story_media sm JOIN media m ON m.id=sm.media_id
             WHERE sm.story_id=s.id AND m.kind='image') AS photos,
           (SELECT COUNT(*) FROM story_media sm JOIN media m ON m.id=sm.media_id
             WHERE sm.story_id=s.id AND m.kind='video') AS videos
    FROM stories s
    LEFT JOIN events e ON e.id = s.event_id
    LEFT JOIN LATERAL (
        SELECT m.thumb_md, m.kind FROM story_media sm JOIN media m ON m.id=sm.media_id
        WHERE sm.story_id=s.id AND m.status='ready' ORDER BY sm.position LIMIT 1) cover ON true
"""


def _attach_media(c, story_id: int, media_ids: list[int]) -> None:
    c.execute("DELETE FROM story_media WHERE story_id=%s", (story_id,))
    if media_ids:
        found = {r["id"] for r in c.execute("SELECT id FROM media WHERE id = ANY(%s)", (media_ids,)).fetchall()}
        missing = [m for m in media_ids if m not in found]
        if missing:
            raise HTTPException(422, f"Media tidak ditemukan: {missing}")
        with c.cursor() as cur:
            cur.executemany("INSERT INTO story_media (story_id, media_id, position) VALUES (%s,%s,%s)",
                            [(story_id, m, i) for i, m in enumerate(dict.fromkeys(media_ids))])


@router.get("/stories")
def list_stories(event_id: int | None = None, limit: int = Query(12, ge=1, le=100),
                 before: str | None = None, before_id: int | None = None,
                 drafts: bool = False, admin: bool = Depends(is_admin)):
    """Feed story terbaru. Halaman berikutnya memakai kursor (before, before_id) = waktu terbit dan id
    story terakhir yang sudah tampil (keyset pagination), bukan OFFSET, supaya tetap cepat walau ribuan story."""
    where, args = ["(s.status='published'" + (" OR true)" if drafts and admin else ")")], []
    if event_id is not None:
        where.append("s.event_id=%s"); args.append(event_id)
    if before is not None and before_id is not None:
        where.append("(COALESCE(s.published_at, s.created_at), s.id) < (%s::timestamptz, %s)")
        args += [before, before_id]
    with db.conn() as c:
        rows = c.execute(f"{STORY_LIST_SQL} WHERE {' AND '.join(where)} "
                         "ORDER BY COALESCE(s.published_at, s.created_at) DESC, s.id DESC LIMIT %s",
                         (*args, limit)).fetchall()
    return [_iso(r) for r in rows]


@router.get("/stories/{story_id}")
def get_story(story_id: int, track: bool = True, admin: bool = Depends(is_admin)):
    """track=false dipakai saat halaman hanya mengecek status video, supaya hitungan baca tidak naik."""
    with db.conn() as c:
        row = c.execute("UPDATE stories SET views = views + %s WHERE id=%s AND (status='published' OR %s) "
                        "RETURNING id", (1 if track else 0, story_id, admin)).fetchone()
        if not row:
            raise HTTPException(404, "Cerita tidak ditemukan.")
        story = c.execute(f"{STORY_LIST_SQL} WHERE s.id=%s", (story_id,)).fetchone()
        body = c.execute("SELECT body FROM stories WHERE id=%s", (story_id,)).fetchone()["body"]
        media = c.execute(
            f"SELECT {', '.join('m.' + col.strip() for col in MEDIA_COLS.split(','))} "
            "FROM story_media sm JOIN media m ON m.id=sm.media_id WHERE sm.story_id=%s ORDER BY sm.position",
            (story_id,)).fetchall()
    return {**_iso(story), "body": body, "media": [_iso(m) for m in media]}


@router.post("/stories", dependencies=[Depends(require_admin)], status_code=201)
def create_story(s: StoryIn):
    if s.event_id is not None:
        _event_or_404(s.event_id)
    with db.conn() as c:
        row = c.execute(
            "INSERT INTO stories (event_id, title, body, author, status, published_at) "
            "VALUES (%s,%s,%s,COALESCE(%s,'Tim CASIO Education Indonesia'),%s, "
            "CASE WHEN %s='published' THEN now() END) RETURNING id, version",
            (s.event_id, s.title.strip(), s.body.strip(), s.author, s.status, s.status)).fetchone()
        _attach_media(c, row["id"], s.media_ids)
    return {"id": row["id"], "version": row["version"], "status": s.status}


@router.patch("/stories/{story_id}", dependencies=[Depends(require_admin)])
def update_story(story_id: int, p: StoryPatch):
    """Edit dengan optimistic locking: kalau admin lain sudah menyimpan duluan, tolak (409)."""
    fields = p.model_dump(exclude_unset=True, exclude={"expected_version", "media_ids"})
    sets, args = [], []
    for k, v in fields.items():
        sets.append(f"{k}=%s"); args.append(v)
    if p.status == "published":
        sets.append("published_at = COALESCE(published_at, now())")
    sets += ["version = version + 1", "updated_at = now()"]
    with db.conn() as c:
        row = c.execute(f"UPDATE stories SET {', '.join(sets)} WHERE id=%s AND version=%s RETURNING id, version",
                        (*args, story_id, p.expected_version)).fetchone()
        if not row:
            cur = c.execute("SELECT version, updated_at FROM stories WHERE id=%s", (story_id,)).fetchone()
            if not cur:
                raise HTTPException(404, "Cerita tidak ditemukan.")
            raise HTTPException(409, {"message": "Cerita sudah diubah admin lain. Muat ulang lalu coba lagi.",
                                      "current": _iso(cur)})
        if p.media_ids is not None:
            _attach_media(c, story_id, p.media_ids)
    return {"id": story_id, "version": row["version"]}


@router.delete("/stories/{story_id}", dependencies=[Depends(require_admin)], status_code=204)
def delete_story(story_id: int):
    with db.conn() as c:
        if not c.execute("DELETE FROM stories WHERE id=%s RETURNING id", (story_id,)).fetchone():
            raise HTTPException(404, "Cerita tidak ditemukan.")


@router.get("/events/{event_id}/media")
def list_media(event_id: int):
    with db.conn() as c:
        rows = c.execute(
            f"SELECT {MEDIA_COLS} FROM media WHERE event_id=%s AND public ORDER BY id",
            (event_id,)).fetchall()
    return [_iso(r) for r in rows]


# ---------------------------------------------------------------- sertifikat
@router.post("/events/{event_id}/certificates", dependencies=[Depends(require_admin)], status_code=202)
def issue_certificates(event_id: int):
    job = queue.enqueue("certificates", {"event_id": event_id}, priority=50,
                        dedupe_key=f"certificates:{event_id}")
    return {"job_id": job}


@router.get("/events/{event_id}/certificates")
def list_certificates(event_id: int, limit: int = Query(50, le=1000)):
    with db.conn() as c:
        rows = c.execute(
            f"SELECT ct.code, {DISPLAY_NAME} AS name, ct.issued_at FROM certificates ct "
            "JOIN people p ON p.id=ct.person_id WHERE ct.event_id=%s ORDER BY ct.id LIMIT %s",
            (event_id, limit)).fetchall()
    return [_iso(r) for r in rows]


@router.get("/certificates/{code}")
def verify_certificate(code: str):
    with db.conn() as c:
        row = c.execute(
            f"""SELECT ct.code, ct.issued_at, {DISPLAY_NAME} AS name, e.title, e.start_date
                FROM certificates ct JOIN people p ON p.id=ct.person_id
                JOIN events e ON e.id=ct.event_id WHERE ct.code=%s""", (code.upper(),)).fetchone()
    if not row:
        raise HTTPException(404, "Sertifikat tidak ditemukan.")
    return {"valid": True, **_iso(row), "pdf": f"/api/certificates/{row['code']}/pdf"}


@router.get("/certificates/{code}/pdf")
def certificate_pdf(code: str):
    path = config.CERT_ROOT / f"{code.upper()}.pdf"
    if not path.exists() or not code.isalnum():
        raise HTTPException(404, "File sertifikat tidak ada.")
    return FileResponse(path, media_type="application/pdf")


# ---------------------------------------------------------------- poin guru
@router.get("/teachers/leaderboard")
def teacher_leaderboard(limit: int = Query(30, le=200)):
    with db.conn() as c:
        rows = c.execute("SELECT * FROM teacher_points_mv ORDER BY total_points DESC, person_id "
                         "LIMIT %s", (limit,)).fetchall()
    return rows


@router.post("/teachers/leaderboard/refresh", dependencies=[Depends(require_admin)], status_code=202)
def refresh_teacher_leaderboard():
    return {"job_id": queue.enqueue("teacher_points", {}, priority=30, dedupe_key="teacher_points")}


# ---------------------------------------------------------------- pencarian
@router.get("/search")
def search(q: str = Query(min_length=2, max_length=60)):
    like = f"%{q}%"
    with db.conn() as c:
        events = c.execute("SELECT id, title, start_date, kind FROM events WHERE title ILIKE %s "
                           "ORDER BY start_date DESC LIMIT 10", (like,)).fetchall()
        schools = c.execute("SELECT id, name, city, province FROM schools WHERE name ILIKE %s "
                            "ORDER BY name LIMIT 10", (like,)).fetchall()
        people = c.execute(
            f"""SELECT p.id, {DISPLAY_NAME} AS name, p.role, s.name AS school FROM people p
                LEFT JOIN schools s ON s.id=p.school_id
                WHERE p.full_name ILIKE %s AND (p.role <> 'student' OR p.guardian_consent)
                ORDER BY p.full_name LIMIT 10""", (like,)).fetchall()
    return {"events": [_iso(e) for e in events], "schools": schools, "people": people}


# ---------------------------------------------------------------- rekap paralel + tugas
class RecapIn(BaseModel):
    workers: int = Field(default=2, ge=1, le=16)
    passing: float = Field(default=60, ge=0, le=100)


@router.post("/reports/recap", status_code=202)
def start_recap(body: RecapIn):
    return {"job_id": queue.enqueue("recap", body.model_dump(), priority=60)}


@router.get("/jobs/{job_id}")
def job_status(job_id: int):
    row = queue.get(job_id)
    if not row:
        raise HTTPException(404, "Tugas tidak ditemukan.")
    return queue.to_json(row)


@router.get("/jobs")
def list_jobs(status: str | None = None, limit: int = Query(20, le=200)):
    with db.conn() as c:
        rows = c.execute(
            "SELECT id, kind, status, priority, attempts, worker, created_at, started_at, finished_at "
            "FROM jobs WHERE (%s::text IS NULL OR status=%s) ORDER BY id DESC LIMIT %s",
            (status, status, limit)).fetchall()
    return [_iso(r) for r in rows]


# ---------------------------------------------------------------- Lab PDC: uji race kuota
class RaceIn(BaseModel):
    mode: str = Field(pattern="^(unsafe|atomic)$")
    registrants: int = Field(default=500, ge=10, le=3000)
    quota: int = Field(default=100, ge=1, le=1000)
    concurrency: int = Field(default=16, ge=2, le=64)


@router.post("/lab/race")
def lab_race(body: RaceIn):
    """Ribuan pendaftar serentak memperebutkan kuota. Bandingkan versi salah dan benar."""
    with db.conn() as c:
        ids = [r["id"] for r in c.execute(
            "SELECT id FROM people WHERE role='student' ORDER BY id LIMIT %s",
            (body.registrants,)).fetchall()]
        if len(ids) < body.registrants:
            raise HTTPException(400, f"Data siswa hanya {len(ids)}. Jalankan seed dulu.")
        ev = c.execute(
            "INSERT INTO events (slug, title, kind, start_date, quota, seats_left, description) "
            "VALUES (%s, 'Lab PDC: uji race kuota', 'program', CURRENT_DATE, %s, %s, 'sementara') "
            "RETURNING id", (f"lab-{uuid.uuid4().hex[:8]}", body.quota, body.quota)).fetchone()
    event_id = ev["id"]
    pool = db.make_pool(body.concurrency + 1)

    def attempt(pid: int) -> bool:
        if body.mode == "unsafe":
            return services.register_unsafe(event_id, pid, pool=pool)
        try:
            services.register(event_id, pid, pool=pool)
            return True
        except (services.QuotaFull, services.AlreadyRegistered):
            return False

    t0 = time.perf_counter()
    try:
        with ThreadPoolExecutor(max_workers=body.concurrency) as ex:
            accepted = sum(ex.map(attempt, ids))
        with db.conn() as c:
            final = c.execute(
                "SELECT seats_left, (SELECT COUNT(*) FROM registrations WHERE event_id=%s) AS registered "
                "FROM events WHERE id=%s", (event_id, event_id)).fetchone()
            c.execute("DELETE FROM events WHERE id=%s", (event_id,))
    finally:
        pool.close()
    registered = final["registered"]
    return {
        "mode": body.mode, "registrants": body.registrants, "quota": body.quota,
        "concurrency": body.concurrency, "accepted_responses": accepted,
        "registered": registered, "seats_left": final["seats_left"],
        "oversold": max(0, registered - body.quota),
        "correct": registered <= body.quota and final["seats_left"] == body.quota - registered,
        "seconds": round(time.perf_counter() - t0, 3),
    }
