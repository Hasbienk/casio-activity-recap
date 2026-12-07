"""Worker: mengambil tugas dari antrian dan mengerjakannya secara paralel.

Jalankan terpisah:      python -m app.worker.runner
Atau di dalam web app:  EMBEDDED_WORKER=1 (default, cocok untuk hosting gratis)

Satu worker punya satu ProcessPoolExecutor berisi WORKER_PROCESSES proses.
Tugas CPU-berat (thumbnail, sertifikat) dibagi ke proses-proses itu.
Worker bisa dijalankan di banyak mesin sekaligus: SKIP LOCKED menjamin
tidak ada tugas yang dikerjakan dua kali.
"""
from __future__ import annotations

import logging
import threading
import time
import traceback
import multiprocessing as mp
from concurrent.futures import Future, ProcessPoolExecutor, ThreadPoolExecutor

from .. import config, db, services
from ..parallel import certificates as certs
from ..parallel import recap as recap_mod
from ..parallel.thumbnails import make_thumbnails
from ..parallel.video import process_video
from . import queue

log = logging.getLogger("worker")
# spawn: aman dipakai dari proses yang punya banyak thread, dan sama dengan perilaku Windows.
SPAWN = mp.get_context("spawn")

_ALL_POOL = ["thumbnail", "video"]
_ALL_INLINE = ["leaderboard", "teacher_points", "recap", "certificates"]
POOL_KINDS = [k for k in _ALL_POOL if not config.WORKER_KINDS or k in config.WORKER_KINDS]
INLINE_KINDS = [k for k in _ALL_INLINE if not config.WORKER_KINDS or k in config.WORKER_KINDS]


class Worker:
    def __init__(self, processes: int = config.WORKER_PROCESSES):
        self.processes = processes
        self.pool = ProcessPoolExecutor(max_workers=processes, mp_context=SPAWN)
        self.inflight: dict[Future, dict] = {}
        # Tugas non-thumbnail (rekap, leaderboard, sertifikat) berjalan di thread
        # terpisah supaya antrian thumbnail tetap jalan saat rekap besar diproses.
        self.inline = ThreadPoolExecutor(max_workers=1)
        self.inline_busy: Future | None = None
        self.stop = threading.Event()

    # ---------------- thumbnail: satu foto = satu tugas di pool ----------------
    def _submit_thumbnails(self) -> int:
        if not POOL_KINDS:
            return 0
        free = self.processes * 2 - len(self.inflight)
        if free <= 0:
            return 0
        jobs = queue.claim(limit=free, kinds=POOL_KINDS)
        for job in jobs:
            p = job["payload"]
            src = str(config.MEDIA_ROOT / "original" / p["stored_name"])
            stem = p["stored_name"].rsplit(".", 1)[0]
            thumbs = str(config.MEDIA_ROOT / "thumbs")
            if job["kind"] == "video":   # satu video = satu proses (ffmpeg 1 thread)
                fut = self.pool.submit(process_video, src, str(config.MEDIA_ROOT / "videos"), thumbs, stem)
            else:
                fut = self.pool.submit(make_thumbnails, src, thumbs, stem)
            self.inflight[fut] = job
        return len(jobs)

    def _collect(self) -> None:
        for fut in [f for f in self.inflight if f.done()]:
            job = self.inflight.pop(fut)
            media_id = job["payload"]["media_id"]
            try:
                res = fut.result()
                with db.conn() as c:
                    c.execute(
                        "UPDATE media SET status='ready', width=%s, height=%s, thumb_sm=%s, "
                        "thumb_md=%s, video_file=%s, duration_s=%s WHERE id=%s",
                        (res["width"], res["height"], res["sm"], res["md"], res.get("video"),
                         res.get("duration"), media_id),
                    )
                if job["kind"] == "video":   # file asli (bisa ratusan MB) tidak diperlukan lagi
                    (config.MEDIA_ROOT / "original" / job["payload"]["stored_name"]).unlink(missing_ok=True)
                queue.finish(job["id"], res)
            except Exception as exc:  # noqa: BLE001
                with db.conn() as c:
                    c.execute("UPDATE media SET status='failed' WHERE id=%s", (media_id,))
                queue.fail(job["id"], repr(exc), max_attempts=1)

    # ---------------- tugas lain dikerjakan langsung ----------------
    def _run_inline(self) -> int:
        if not INLINE_KINDS:
            return 0
        if self.inline_busy is not None and not self.inline_busy.done():
            return 1
        jobs = queue.claim(limit=1, kinds=INLINE_KINDS)
        if jobs:
            self.inline_busy = self.inline.submit(self._do_inline, jobs[0])
        return len(jobs)

    def _do_inline(self, job: dict) -> None:
        try:
            result = self.handle(job["kind"], job["payload"])
            queue.finish(job["id"], result)
        except Exception:  # noqa: BLE001
            queue.fail(job["id"], traceback.format_exc())

    def handle(self, kind: str, p: dict) -> dict:
        if kind == "leaderboard":
            return services.rebuild_leaderboard(int(p["event_id"]))
        if kind == "teacher_points":
            return services.refresh_teacher_points()
        if kind == "recap":
            workers = max(1, min(int(p.get("workers", 2)), 16))
            return recap_mod.run_recap(workers=workers, passing=float(p.get("passing", 60)))
        if kind == "certificates":
            return self.issue_certificates(int(p["event_id"]))
        raise ValueError(f"jenis tugas tidak dikenal: {kind}")

    def issue_certificates(self, event_id: int) -> dict:
        t0 = time.perf_counter()
        with db.conn() as c:
            ev = c.execute("SELECT title, start_date FROM events WHERE id=%s", (event_id,)).fetchone()
            people = c.execute(
                """
                SELECT DISTINCT p.id, p.full_name, COALESCE(s.name, '') AS school
                FROM people p LEFT JOIN schools s ON s.id = p.school_id
                WHERE p.id IN (SELECT person_id FROM registrations WHERE event_id=%s
                               UNION SELECT person_id FROM scores WHERE event_id=%s)
                """,
                (event_id, event_id),
            ).fetchall()
        rows = []
        futures = []
        for person in people:
            code = certs.certificate_code(event_id, person["id"], config.ADMIN_TOKEN)
            futures.append(self.pool.submit(
                certs.render_certificate, str(config.CERT_ROOT), code, person["full_name"],
                person["school"], ev["title"], ev["start_date"].strftime("%d %B %Y"),
                f"/verify/{code}"))
            rows.append((event_id, person["id"], code, f"{code}.pdf"))
        for f in futures:
            f.result()
        with db.conn() as c:
            with c.cursor() as cur:
                cur.executemany(
                    "INSERT INTO certificates (event_id, person_id, code, file_name) "
                    "VALUES (%s, %s, %s, %s) ON CONFLICT (event_id, person_id) DO NOTHING",
                    rows,
                )
        return {"event_id": event_id, "issued": len(rows), "processes": self.processes,
                "seconds": round(time.perf_counter() - t0, 3)}

    def loop(self, idle_sleep: float = 0.5) -> None:
        log.info("worker aktif: %s proses", self.processes)
        last_stale_check = 0.0
        while not self.stop.is_set():
            try:
                if time.time() - last_stale_check > 60:
                    queue.requeue_stale()
                    last_stale_check = time.time()
                busy = self._submit_thumbnails()
                self._collect()
                busy += self._run_inline()
                if not busy and not self.inflight:
                    self.stop.wait(idle_sleep)
                else:
                    time.sleep(0.05)
            except Exception:  # noqa: BLE001
                log.exception("kesalahan di loop worker")
                self.stop.wait(2)
        self.inline.shutdown(wait=True)
        self.pool.shutdown(wait=True, cancel_futures=True)


_embedded: Worker | None = None


def start_embedded() -> Worker:
    global _embedded
    _embedded = Worker()
    threading.Thread(target=_embedded.loop, name="embedded-worker", daemon=True).start()
    return _embedded


def stop_embedded() -> None:
    if _embedded is not None:
        _embedded.stop.set()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    db.migrate()
    w = Worker()
    try:
        w.loop()
    except KeyboardInterrupt:
        w.stop.set()
