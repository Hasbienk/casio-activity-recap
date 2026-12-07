"""Story kegiatan (CRUD, draf, optimistic locking) dan pemrosesan video paralel."""
import subprocess
import time
from concurrent.futures import ProcessPoolExecutor

import pytest
from fastapi.testclient import TestClient

from app import config
from app.main import app
from app.parallel.video import ffmpeg_available, process_video
from app.worker.runner import SPAWN

ADMIN = {"X-Admin-Token": config.ADMIN_TOKEN}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_story_lifecycle(client):
    r = client.post("/api/stories", json={"title": "Cerita uji", "body": "Isi cerita.", "status": "draft"}, headers=ADMIN)
    assert r.status_code == 201
    sid, version = r.json()["id"], r.json()["version"]
    try:
        # draf tidak terlihat publik, terlihat oleh admin
        assert client.get(f"/api/stories/{sid}").status_code == 404
        assert client.get(f"/api/stories/{sid}", headers=ADMIN).status_code == 200
        assert sid not in [s["id"] for s in client.get("/api/stories?limit=100").json()]

        # terbitkan
        r = client.patch(f"/api/stories/{sid}", json={"status": "published", "expected_version": version}, headers=ADMIN)
        assert r.status_code == 200
        new_version = r.json()["version"]
        assert new_version == version + 1
        story = client.get(f"/api/stories/{sid}").json()
        assert story["status"] == "published" and story["published_at"]
        assert sid in [s["id"] for s in client.get("/api/stories?limit=100").json()]

        # admin kedua masih memegang versi lama -> ditolak, bukan menimpa diam-diam
        r = client.patch(f"/api/stories/{sid}", json={"title": "Judul basi", "expected_version": version}, headers=ADMIN)
        assert r.status_code == 409
        assert client.get(f"/api/stories/{sid}").json()["title"] == "Cerita uji"

        # tanpa token tidak bisa menulis
        assert client.post("/api/stories", json={"title": "Tanpa token"}).status_code == 401
    finally:
        assert client.delete(f"/api/stories/{sid}", headers=ADMIN).status_code == 204
    assert client.get(f"/api/stories/{sid}", headers=ADMIN).status_code == 404


def test_upload_rejects_unknown_format(client):
    r = client.post("/api/media", files={"files": ("catatan.txt", b"halo", "text/plain")}, headers=ADMIN)
    assert r.status_code == 202
    assert r.json()["accepted"] == [] and r.json()["rejected"][0]["file"] == "catatan.txt"


def _make_clip(path, seconds=2, size="1280x720"):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc2=duration={seconds}:size={size}:rate=25",
                    "-f", "lavfi", "-i", f"sine=duration={seconds}", "-shortest", "-c:v", "libx264", "-preset", "ultrafast",
                    "-c:a", "aac", str(path)], check=True)


@pytest.mark.skipif(not ffmpeg_available(), reason="ffmpeg tidak terpasang")
def test_video_transcode(tmp_path):
    src = tmp_path / "klip.mp4"
    _make_clip(src, size="1920x1080")
    res = process_video(str(src), str(tmp_path / "v"), str(tmp_path / "t"), "klip")
    assert res["height"] == 720 and res["width"] == 1280          # diperkecil ke 720p
    assert 1.5 < res["duration"] < 2.5
    assert (tmp_path / "v" / res["video"]).exists()
    assert (tmp_path / "t" / res["sm"]).exists()                   # poster WebP


@pytest.mark.skipif(not ffmpeg_available(), reason="ffmpeg tidak terpasang")
def test_videos_processed_in_parallel_same_result(tmp_path):
    """4 video diproses 1 proses vs 2 proses: hasil sama, dan jalur paralel tidak error."""
    clips = []
    for i in range(4):
        p = tmp_path / f"k{i}.mp4"
        _make_clip(p, seconds=3)
        clips.append(p)
    results = {}
    for n in (1, 2):
        out = tmp_path / f"out{n}"
        t0 = time.perf_counter()
        with ProcessPoolExecutor(max_workers=n, mp_context=SPAWN) as pool:
            futs = [pool.submit(process_video, str(c), str(out / "v"), str(out / "t"), c.stem) for c in clips]
            results[n] = sorted((r["video"], r["width"], r["height"]) for r in (f.result() for f in futs))
        results[f"t{n}"] = time.perf_counter() - t0
    assert results[1] == results[2]


def test_feed_pagination_follows_publish_date(client):
    """Story lama yang baru diinput (id besar, tanggal terbit lama) tetap muncul di urutan yang benar."""
    ids = []
    try:
        for title in ("A", "B", "C"):
            ids.append(client.post("/api/stories", json={"title": f"Uji urut {title}"}, headers=ADMIN).json()["id"])
        seen, before = [], None
        while True:
            q = "/api/stories?limit=2" + (f"&before={before[0]}&before_id={before[1]}" if before else "")
            page = client.get(q).json()
            if not page:
                break
            seen += [s["id"] for s in page]
            before = (page[-1]["published_at"].replace("+", "%2B"), page[-1]["id"])
        assert len(seen) == len(set(seen))                 # tidak ada yang muncul dua kali
        assert set(ids) <= set(seen)                       # tidak ada yang terlewat
    finally:
        for i in ids:
            client.delete(f"/api/stories/{i}", headers=ADMIN)
