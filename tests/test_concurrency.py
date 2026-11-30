"""Uji kebenaran di bawah konkurensi: inti dari Session 5 dan 6."""
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

import pytest

from app import db, services
from app.parallel import recap
from app.worker import queue


def test_quota_never_exceeded(students, event):
    eid = event(quota=50)
    pool = db.make_pool(25)

    def attempt(pid):
        try:
            services.register(eid, pid, pool=pool)
            return True
        except (services.QuotaFull, services.AlreadyRegistered):
            return False

    try:
        with ThreadPoolExecutor(max_workers=24) as ex:
            accepted = sum(ex.map(attempt, students))
    finally:
        pool.close()
    with db.conn() as c:
        n = c.execute("SELECT COUNT(*) AS n FROM registrations WHERE event_id=%s", (eid,)).fetchone()["n"]
        left = c.execute("SELECT seats_left FROM events WHERE id=%s", (eid,)).fetchone()["seats_left"]
    assert accepted == 50 and n == 50 and left == 0


def test_double_registration_rejected(students, event):
    eid = event(quota=10)
    services.register(eid, students[0])
    with pytest.raises(services.AlreadyRegistered):
        services.register(eid, students[0])
    with db.conn() as c:
        assert c.execute("SELECT seats_left FROM events WHERE id=%s", (eid,)).fetchone()["seats_left"] == 9


def test_optimistic_locking_rejects_stale_judge(students, event):
    eid, pid = event(), students[0]
    first = services.save_score(eid, pid, "final", Decimal("70"), "Juri A", None)
    assert first["version"] == 1
    services.save_score(eid, pid, "final", Decimal("80"), "Juri A", 1)        # versi jadi 2
    with pytest.raises(services.VersionConflict) as err:
        services.save_score(eid, pid, "final", Decimal("90"), "Juri B", 1)    # basi
    assert float(err.value.current["score"]) == 80.0 and err.value.current["version"] == 2


def test_leaderboard_job_is_deduplicated(students, event):
    eid = event()
    for pid in students[:20]:
        services.save_score(eid, pid, "final", Decimal("50"), "Juri", None)
    with db.conn() as c:
        n = c.execute("SELECT COUNT(*) AS n FROM jobs WHERE kind='leaderboard' AND status='queued' "
                      "AND payload->>'event_id' = %s", (str(eid),)).fetchone()["n"]
    assert n == 1  # 20 perubahan nilai -> 1 tugas di antrian


def test_skip_locked_never_hands_out_same_job_twice(event):
    eid = event()
    ids = [queue.enqueue("noop-test", {"event_id": eid, "i": i}) for i in range(60)]
    with ThreadPoolExecutor(max_workers=6) as ex:
        batches = list(ex.map(lambda _: queue.claim(limit=10, kinds=["noop-test"]), range(6)))
    claimed = [j["id"] for b in batches for j in b]
    assert len(claimed) == len(set(claimed)) == 60
    assert set(claimed) == set(ids)


def test_recap_identical_for_any_worker_count():
    one = recap.run_recap(workers=1)
    two = recap.run_recap(workers=2)
    three = recap.run_recap(workers=3)
    assert one["checksum"] == two["checksum"] == three["checksum"]
    assert one["by_province"] == two["by_province"] == three["by_province"]
