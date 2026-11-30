"""Uji API end-to-end dengan TestClient (worker tidak dijalankan)."""
from fastapi.testclient import TestClient

from app import config
from app.main import app

H = {"X-Admin-Token": config.ADMIN_TOKEN}


def test_health_and_stats():
    with TestClient(app) as c:
        assert c.get("/api/health").json()["ok"] is True
        assert "events" in c.get("/api/stats").json()


def test_admin_required():
    with TestClient(app) as c:
        r = c.post("/api/events", json={"title": "x" * 5, "kind": "training", "start_date": "2026-01-01"})
        assert r.status_code == 401


def test_event_flow(students):
    with TestClient(app) as c:
        ev = c.post("/api/events", headers=H, json={"title": "Uji API", "kind": "competition",
                                                    "start_date": "2026-12-01", "quota": 2}).json()
        eid = ev["id"]
        assert c.post(f"/api/events/{eid}/register", json={"person_id": students[0]}).status_code == 201
        assert c.post(f"/api/events/{eid}/register", json={"person_id": students[1]}).status_code == 201
        assert c.post(f"/api/events/{eid}/register", json={"person_id": students[2]}).status_code == 409
        views1 = c.get(f"/api/events/{eid}").json()["views"]
        views2 = c.get(f"/api/events/{eid}").json()["views"]
        assert views2 == views1 + 1
        s = c.post(f"/api/events/{eid}/scores", headers=H,
                   json={"person_id": students[0], "score": 75, "judge": "J"}).json()
        assert s["version"] == 1
        stale = c.post(f"/api/events/{eid}/scores", headers=H,
                       json={"person_id": students[0], "score": 80, "judge": "K", "expected_version": 5})
        assert stale.status_code == 409
        from app import db
        with db.conn() as conn:
            conn.execute("DELETE FROM jobs WHERE payload->>'event_id' = %s", (str(eid),))
            conn.execute("DELETE FROM events WHERE id=%s", (eid,))
