import os
import sys
import uuid
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("EMBEDDED_WORKER", "0")

from app import db  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def schema():
    db.migrate()
    yield
    db.close_pool()


@pytest.fixture
def students():
    """Buat 300 siswa uji di sekolah uji; dihapus setelah tes."""
    tag = uuid.uuid4().hex[:6]
    with db.conn() as c:
        sid = c.execute("INSERT INTO schools (name, level, city, province) VALUES (%s,'SMA','Uji','Uji') "
                        "RETURNING id", (f"SMA Uji {tag}",)).fetchone()["id"]
        ids = [r["id"] for r in c.execute(
            "INSERT INTO people (full_name, role, school_id, guardian_consent) "
            "SELECT 'Siswa Uji ' || g, 'student', %s, true FROM generate_series(1, 300) g RETURNING id",
            (sid,)).fetchall()]
    yield ids
    with db.conn() as c:
        c.execute("DELETE FROM registrations WHERE person_id = ANY(%s)", (ids,))
        c.execute("DELETE FROM scores WHERE person_id = ANY(%s)", (ids,))
        c.execute("DELETE FROM people WHERE id = ANY(%s)", (ids,))
        c.execute("DELETE FROM schools WHERE id = %s", (sid,))


@pytest.fixture
def event():
    def make(quota=None):
        with db.conn() as c:
            return c.execute("INSERT INTO events (slug, title, kind, start_date, quota, seats_left) "
                             "VALUES (%s, 'Uji', 'competition', CURRENT_DATE, %s, %s) RETURNING id",
                             (f"test-{uuid.uuid4().hex[:8]}", quota, quota)).fetchone()["id"]
    made = []

    def factory(quota=None):
        eid = make(quota); made.append(eid); return eid
    yield factory
    with db.conn() as c:
        c.execute("DELETE FROM jobs WHERE payload->>'event_id' = ANY(%s)", ([str(i) for i in made],))
        c.execute("DELETE FROM events WHERE id = ANY(%s)", (made,))
