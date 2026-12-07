"""Bangun versi statis (GitHub Pages) dari tampilan aplikasi + snapshot data.

    uvicorn app.main:app --port 8000      # jalankan server dulu (database sudah di-seed)
    python -m scripts.build_static         # menulis ke folder docs/

Hasilnya: docs/index.html, docs/static/* (salinan app/static), docs/data/snapshot.json.
Jalankan ulang setiap kali tampilan atau data berubah, lalu commit folder docs/.
"""
from __future__ import annotations

import argparse
import json
import shutil
import urllib.parse
import urllib.request
from pathlib import Path

from app import db

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "app" / "static"
DOCS = ROOT / "docs"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8000/api")
    ap.add_argument("--live-url", default="", help="alamat versi server (Render), ditampilkan di banner")
    args = ap.parse_args()

    def get(path: str):
        with urllib.request.urlopen(args.base + path) as r:
            return json.load(r)

    events = get("/events?limit=200")
    snap = {"stats": get("/stats"), "events": events, "event": {}, "leaderboard": {}, "participants": {},
            "insights": {"default": get("/insights")}, "teachers": get("/teachers/leaderboard?limit=30")}
    # Story ikut disalin. Foto/video di server tidak ada di GitHub Pages, jadi lampirannya dikosongkan.
    snap["stories"] = [{**st, "cover_thumb": None, "photos": 0, "videos": 0} for st in get("/stories?limit=100")]
    snap["story"] = {str(st["id"]): {**get(f"/stories/{st['id']}?track=false"), "media": [], "cover_thumb": None}
                     for st in snap["stories"]}
    for e in events:
        eid = str(e["id"])
        ev = get(f"/events/{eid}")
        ev["views"] = e["views"]
        snap["event"][eid] = ev
        rounds = [r for r in (ev.get("rounds") or []) if r]
        if rounds:
            snap["leaderboard"][eid] = {r: get(f"/events/{eid}/leaderboard?round={urllib.parse.quote(r)}&limit=50")
                                        for r in rounds}
            snap["insights"][eid] = get(f"/insights?event_id={eid}")
        parts = get(f"/events/{eid}/participants?limit=200")
        if parts:
            snap["participants"][eid] = parts

    with db.connect_direct() as c:
        snap["schools"] = c.execute(
            "SELECT name, city, province FROM schools ORDER BY province, name").fetchall()
        snap["certificates"] = [
            {**r, "start_date": r["start_date"].isoformat(), "issued_at": r["issued_at"].isoformat()}
            for r in c.execute(
                f"""
                SELECT ct.code, ct.event_id, {db_display_name()} AS name, e.title, e.start_date, ct.issued_at
                FROM certificates ct JOIN people p ON p.id = ct.person_id JOIN events e ON e.id = ct.event_id
                ORDER BY ct.event_id, ct.code
                """).fetchall()]

    if (DOCS / "static").exists():
        shutil.rmtree(DOCS / "static")
    shutil.copytree(STATIC, DOCS / "static", ignore=shutil.ignore_patterns("index.html"))
    (DOCS / "data").mkdir(parents=True, exist_ok=True)
    (DOCS / "data" / "snapshot.json").write_text(json.dumps(snap, ensure_ascii=False, separators=(",", ":"), default=str))

    html = (STATIC / "index.html").read_text()
    html = html.replace('href="/static/', 'href="static/').replace('src="/static/', 'src="static/')
    html = html.replace("this.src='/static/", "this.src='static/")
    html = html.replace('<a href="/docs" target="_blank" rel="noopener">Dokumentasi API</a>\n', "")
    live = (f' <a href="{args.live_url}">Buka versi lengkap</a>.' if args.live_url else "")
    banner = ('<div class="demo-bar">Versi demo: data hanya bisa dibaca, dan fitur paralel berjalan di browsermu.'
              f'{live}</div>\n  <header')
    html = html.replace("<header", banner, 1)
    html = html.replace('<script src="static/app.js',
                        '<script>window.ASSET_BASE = "static";</script>\n  <script src="static/static.js"></script>\n  <script src="static/app.js')
    (DOCS / "index.html").write_text(html)
    size = (DOCS / "data" / "snapshot.json").stat().st_size
    print(f"docs/ siap: {len(events)} kegiatan, snapshot {size / 1024:.0f} KB")


def db_display_name() -> str:
    from app.api import DISPLAY_NAME
    return DISPLAY_NAME


if __name__ == "__main__":
    main()
