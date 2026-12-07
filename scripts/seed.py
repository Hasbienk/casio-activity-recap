"""Isi database dengan kegiatan CASIO yang nyata (dari artikel publik) + data sintetis.

    python -m scripts.seed                 # ukuran kecil (cocok untuk hosting gratis)
    python -m scripts.seed --extra 1000000 # tambah 1 juta nilai untuk benchmark lokal
    python -m scripts.seed --reset         # kosongkan dulu semua tabel

Nama kegiatan, tanggal, lokasi, dan jumlah peserta diambil dari artikel resmi
CASIO Indonesia (lihat source_url). Nama orang dan nilai adalah DATA SINTETIS
yang dibuat acak dengan seed tetap, jadi hasilnya sama setiap dijalankan.
"""
from __future__ import annotations

import argparse
import random
import time
from datetime import date

from app import db

SEED = 2026
B = "https://www.casio.com/id/scientific-calculators/blogs-for-teachers/"

# (slug, judul, jenis, mulai, selesai, lokasi, provinsi, peserta, sumber)
EVENTS = [
    ("prism-2025-final", "Final CASIO PRISM 2025", "competition", date(2025, 11, 20), None,
     "Universitas Negeri Jakarta", "DKI Jakarta", 185,
     B + "Education-Events/CASIO-PRISM-2025-Final-Round-Competition/"),
    ("prism-2025-penyisihan", "Penyisihan CASIO PRISM 2025 (13 sekolah)", "competition",
     date(2025, 9, 25), date(2025, 10, 10), "13 sekolah calon Sekolah Model", "DKI Jakarta", 1227,
     B + "Education-Events/Kompetisi-CASIO-Prism-2025-Babak-Penyisihan/"),
    ("ma-dki-2025", "Pelatihan Pelatih Guru Madrasah Aliyah DKI Jakarta", "training",
     date(2025, 5, 19), date(2025, 5, 21), "Jakarta", "DKI Jakarta", 30,
     B + "Education-Events/Madrasah-Aliyah-DKI-Jakarta/"),
    ("pre-model-2025", "Pelatihan Pre-Model School Jakarta", "training",
     date(2025, 2, 5), date(2025, 2, 7), "Jakarta", "DKI Jakarta", 40,
     B + "Education-Events/Casio-Math-Training-Preparing-Teachers-and-Students-for-the-Future/"),
    ("karangasem-2024", "Pelatihan Guru Matematika SMA Karangasem", "training",
     date(2024, 11, 12), None, "Karangasem", "Bali", 40,
     B + "Education-Events/Strengthening-the-Competence-of-High-School-Mathematics-Teachers-in-Karangasem-Bali-in-the-Digital-Era/"),
    ("ma-fx350cw-2024", "Pelatihan ClassWiz fx-350CW Guru MA DKI", "training",
     date(2024, 10, 30), None, "Jakarta", "DKI Jakarta", 50,
     B + "Education-Events/Revolutionizing-Mathematics-Learning-MA-Teachers-in-DKI-Jakarta-Ready-to-create-Interactive-Classes-by-attending-training-using-the-casio-classwiz-fx-350cw/"),
    ("jabar-100-2024", "Pelatihan 100 Guru Jawa Barat", "training",
     date(2024, 8, 21), date(2024, 8, 23), "Bandung", "Jawa Barat", 100,
     B + "Education-Events/Training-for-100-Teachers-in-West-Java/"),
    ("semarang-2024", "Pelatihan MGMP Matematika Kota Semarang", "training",
     date(2024, 7, 29), date(2024, 8, 1), "SMAN 3 Semarang", "Jawa Tengah", 100,
     B + "Education-Events/Over-100-teachers-in-Semarang-discover-new-and-exciting-ways-to-teach-Mathematics/"),
    ("mgmp-fiskim-2024", "Pelatihan MGMP Fisika dan Kimia DKI", "training",
     date(2024, 6, 5), date(2024, 6, 12), "SMAN 70 dan SMAN 47 Jakarta", "DKI Jakarta", 92,
     B + "Education-Events/Pertama-Kali-Pelatihan-CASIO-Bersama-dengan-MGMP-Fisika-dan-MGMP-Kimia-DKI-Jakarta11/"),
    ("tot-jabar-2024", "Pelatihan Pelatih Guru Matematika SMA/SMK Jawa Barat", "training",
     date(2024, 5, 15), date(2024, 5, 18), "Bandung", "Jawa Barat", 52,
     B + "Education-Events/West-Java-High-School-Vocational-School-Mathematics-Teacher-Trainer-Training-2024/"),
    ("classpad-jateng-diy-2024", "Pelatihan Pelatih Classpad.net Jawa Tengah dan DIY", "training",
     date(2024, 1, 24), date(2024, 2, 3), "Jawa Tengah dan DIY", "Jawa Tengah", 72,
     B + "Education-Events/Classpad-net-Trainer-Training-in-Central-Java/"),
    ("sumbar-2023-final", "Final CASIO 3rd Math Competition Sumatera Barat", "competition",
     date(2023, 9, 26), None, "UPI Convention Center Padang", "Sumatera Barat", 150,
     B + "Education-Events/CASIO-3rd-Math-Competition-Sumatera-Barat-2023/"),
    ("sumbar-2023-penyisihan", "Penyisihan Online CASIO 3rd Math Competition Sumatera Barat",
     "competition", date(2023, 9, 1), date(2023, 9, 2), "Online (Zoom + testmoz)",
     "Sumatera Barat", 2811,
     B + "Education-Events/CASIO-3rd-Math-Competition-Sumatera-Barat-2023/"),
    ("pengimbasan-dki-2023", "Pengimbasan Pelatihan 20 Wilayah MGMP DKI Jakarta", "training",
     date(2023, 10, 1), None, "20 wilayah DKI Jakarta", "DKI Jakarta", 720,
     B + "Education-Events/Evaluation-of-DKI-Jakarta-High-School-Vocational-School-Mathematics-Teacher-Area-Training-Phase-II/"),
    ("tot-nasional-2023", "Pelatihan Pelatih Guru Matematika (DKI + 6 provinsi)", "training",
     date(2023, 8, 14), date(2023, 8, 16), "Jakarta", "DKI Jakarta", 58,
     B + "Education-Events/Training-of-Mathematics-Teacher-Trainers/"),
    ("ctm-6", "Kompetisi CASIO Teacher Members ke-6", "program",
     date(2022, 11, 1), date(2023, 2, 28), "Online", None, 0,
     "https://edu.casio.com/id/forteachers/portal/ctpc/pdf/Terms_and_Conditions_CTM_Competition_6.pdf"),
    ("ibl-sumbar-2022", "Pelatihan IBL di 8 Cabang Dinas Sumatera Barat", "training",
     date(2022, 5, 23), date(2022, 6, 18), "8 Cabang Dinas", "Sumatera Barat", 315,
     B + "EDU-Port-Project/CASIO-and-EDU-Port-Japan-Roadshow/"),
]

# Sekolah nyata peserta PRISM 2025 (jumlah peserta dari artikel resmi).
PRISM_SCHOOLS = [
    ("MAN 22 Jakarta", "MA", 216), ("SMAN 77 Jakarta", "SMA", 229), ("MAN 11 Jakarta", "MA", 122),
    ("MAN 13 Jakarta", "MA", 119), ("SMKN 22 Jakarta", "SMK", 114), ("SMKN 32 Jakarta", "SMK", 73),
    ("MAN 7 Jakarta", "MA", 68), ("SMA Pangudi Luhur", "SMA", 61), ("SMAN 72 Jakarta", "SMA", 54),
    ("SMAN 20 Jakarta", "SMA", 51), ("SMAN 47 Jakarta", "SMA", 49), ("SMAN 25 Jakarta", "SMA", 41),
    ("SMAN 89 Jakarta", "SMA", 30),
]

PROVINCES = {
    "DKI Jakarta": ["Jakarta Pusat", "Jakarta Selatan", "Jakarta Timur", "Jakarta Barat", "Jakarta Utara"],
    "Jawa Barat": ["Bandung", "Bogor", "Bekasi", "Tasikmalaya", "Sukabumi", "Cianjur"],
    "Jawa Tengah": ["Semarang", "Jepara", "Solo", "Magelang", "Pekalongan"],
    "DI Yogyakarta": ["Yogyakarta", "Sleman", "Bantul"],
    "Bali": ["Denpasar", "Karangasem", "Gianyar", "Buleleng"],
    "Sumatera Barat": ["Padang", "Bukittinggi", "Payakumbuh", "Solok", "Pariaman"],
    "Banten": ["Serang", "Tangerang", "Cilegon"],
    "Jawa Timur": ["Surabaya", "Malang", "Sidoarjo"],
}

FIRST = ("Adi Agus Ahmad Aisyah Alya Andi Anisa Arif Ayu Bagas Bima Budi Citra Dani Dewi Dimas Dina "
         "Eka Fajar Farhan Fitri Gilang Hana Hendra Ilham Indah Intan Joko Kevin Kirana Laras Lestari "
         "Maya Muhammad Nabila Nadia Naufal Nayla Nur Putri Raka Rani Reza Rizki Sari Satria Sinta "
         "Siti Taufik Tiara Umar Vina Wahyu Wulan Yoga Yusuf Zahra").split()
LAST = ("Pratama Saputra Wijaya Santoso Hidayat Kurniawan Lestari Wibowo Nugroho Rahmawati Setiawan "
        "Permana Utami Siregar Nasution Harahap Simanjuntak Putra Putri Ramadhan Maharani Firmansyah "
        "Gunawan Halim Hakim Iskandar Kusuma Purnomo Susanto Syahputra Tanjung Wulandari Yulianti").split()


def name(rng: random.Random) -> str:
    return f"{rng.choice(FIRST)} {rng.choice(LAST)}"


def score(rng: random.Random, mean: float = 62, sd: float = 15) -> float:
    return round(min(100, max(0, rng.gauss(mean, sd))), 2)


def copy_rows(c, table: str, cols: list[str], rows) -> None:
    with c.cursor() as cur:
        with cur.copy(f"COPY {table} ({', '.join(cols)}) FROM STDIN") as cp:
            for r in rows:
                cp.write_row(r)


def reset(c) -> None:
    c.execute("TRUNCATE certificates, teacher_points, media, leaderboard, score_history, scores, "
              "registrations, events, people, schools, jobs RESTART IDENTITY CASCADE")


def make_schools(c, rng) -> dict[str, list[int]]:
    """Sekolah nyata PRISM + sekolah sintetis per provinsi. Kembalikan id per provinsi."""
    rows = [(n, lvl, "Jakarta", "DKI Jakarta") for n, lvl, _ in PRISM_SCHOOLS]
    seen = {(r[0], r[2]) for r in rows}
    for prov, cities in PROVINCES.items():
        count = 201 if prov == "Sumatera Barat" else 60
        for i in range(count):
            city = cities[i % len(cities)]
            lvl = rng.choices(["SMA", "SMK", "MA", "SMP"], [5, 3, 1, 1])[0]
            prefix = {"SMA": "SMAN", "SMK": "SMKN", "MA": "MAN", "SMP": "SMPN"}[lvl]
            n = f"{prefix} {i // len(cities) + 1} {city}"
            if (n, city) in seen:
                continue
            seen.add((n, city))
            rows.append((n, lvl, city, prov))
    copy_rows(c, "schools", ["name", "level", "city", "province"], rows)
    by_prov: dict[str, list[int]] = {}
    for r in c.execute("SELECT id, province FROM schools ORDER BY id").fetchall():
        by_prov.setdefault(r["province"], []).append(r["id"])
    return by_prov


def make_people(c, rng, role: str, school_ids: list[int], n: int, grade_pool=None) -> list[int]:
    start = c.execute("SELECT COALESCE(MAX(id), 0) AS m FROM people").fetchone()["m"]
    rows = []
    for _ in range(n):
        consent = role != "student" or rng.random() < 0.7
        grade = rng.choice(grade_pool) if grade_pool else None
        rows.append((name(rng), role, rng.choice(school_ids), grade, consent))
    copy_rows(c, "people", ["full_name", "role", "school_id", "grade", "guardian_consent"], rows)
    return list(range(start + 1, start + n + 1))


# Contoh story. Isinya ditulis ulang dari fakta di artikel resmi CASIO (tautan sumber ikut disimpan).
DEMO_STORIES = {
    "prism-2025-final": (
        "Final PRISM 2025 di UNJ, puncak dari penyisihan 1.227 siswa",
        "Setelah babak penyisihan yang diikuti 1.227 siswa dari 13 sekolah di Jakarta, CASIO PRISM 2025 "
        "ditutup dengan babak final pada 20 November 2025 di Universitas Negeri Jakarta.\n\n"
        "Para finalis mengerjakan soal yang menuntut penalaran, bukan sekadar hafalan rumus, dengan bantuan "
        "kalkulator ilmiah ClassWiz. Nilai final masuk ke leaderboard secara langsung begitu juri menyimpannya."),
    "ma-dki-2025": (
        "Guru Madrasah Aliyah Jakarta belajar menjadi pelatih",
        "Pada 19 sampai 21 Mei 2025, CASIO Education Indonesia bekerja sama dengan Kanwil Kemenag DKI Jakarta "
        "melatih guru matematika Madrasah Aliyah agar bisa menjadi pelatih bagi rekan-rekannya.\n\n"
        "Fokus pelatihannya adalah memakai kalkulator ilmiah untuk memperkuat pemahaman konsep matematika dasar, "
        "lalu membagikan cara mengajar itu ke madrasah masing-masing."),
    "sumbar-2023-penyisihan": (
        "2.811 siswa Sumatera Barat ikut penyisihan online",
        "Penyisihan CASIO 3rd Math Competition Sumatera Barat 2023 diikuti 2.811 siswa dari 142 SMA dan 59 SMK. "
        "Seluruh penyisihan berlangsung online.\n\n"
        "Lonjakan ribuan peserta yang mendaftar dan mengerjakan soal dalam waktu bersamaan inilah yang menjadi "
        "alasan sistem ini memakai kuota atomic dan antrean worker: tidak ada kursi yang terjual dua kali dan "
        "halaman tetap cepat walau ramai."),
}


def seed_stories(c) -> None:
    """Isi contoh story jika belum ada story sama sekali."""
    if c.execute("SELECT COUNT(*) AS n FROM stories").fetchone()["n"]:
        return
    for slug, (title, body) in DEMO_STORIES.items():
        ev = c.execute("SELECT id, source_url, start_date FROM events WHERE slug=%s", (slug,)).fetchone()
        if not ev:
            continue
        if ev["source_url"]:
            body += f"\n\nSumber: {ev['source_url']}"
        c.execute(
            "INSERT INTO stories (event_id, title, body, author, status, published_at) "
            "VALUES (%s, %s, %s, 'Contoh, ditulis ulang dari artikel resmi CASIO', 'published', "
            "%s::date + time '17:00')",
            (ev["id"], title, body, ev["start_date"]))
    c.commit()


def backfill_reported(c) -> None:
    """Isi jumlah peserta versi artikel. Aman dijalankan berulang (database lama ikut terisi)."""
    for slug, *_rest in EVENTS:
        n = _rest[-2]
        c.execute("UPDATE events SET reported_participants=%s WHERE slug=%s", (n or None, slug))
    c.commit()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--reset", action="store_true")
    ap.add_argument("--extra", type=int, default=20000,
                    help="jumlah nilai sintetis tambahan untuk simulasi skala nasional")
    args = ap.parse_args()
    rng = random.Random(SEED)
    t0 = time.perf_counter()
    db.migrate()
    with db.connect_direct() as c:
        if args.reset:
            reset(c)
        elif c.execute("SELECT COUNT(*) AS n FROM events").fetchone()["n"]:
            backfill_reported(c)
            seed_stories(c)
            print("Database sudah berisi data. Pakai --reset untuk mengisi ulang.")
            return
        by_prov = make_schools(c, rng)
        all_schools = [i for ids in by_prov.values() for i in ids]

        ev_ids = {}
        for slug, title, kind, s, e, loc, prov, n, url in EVENTS:
            desc = f"Peserta tercatat di artikel resmi: {n:,}".replace(",", ".") if n else None
            if slug == "pengimbasan-dki-2023":
                desc += ". Tanggal perkiraan: artikel tidak menyebut tanggal pelaksanaan."
            ev_ids[slug] = c.execute(
                "INSERT INTO events (slug, title, kind, start_date, end_date, location, province, "
                "description, source_url) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id",
                (slug, title, kind, s, e, loc, prov, desc, url)).fetchone()["id"]
        # Satu kegiatan mendatang dengan kuota, untuk mencoba pendaftaran.
        ev_ids["upcoming"] = c.execute(
            "INSERT INTO events (slug, title, kind, start_date, location, province, description, "
            "quota, seats_left) VALUES ('prism-2026-pendaftaran', 'CASIO PRISM 2026 (simulasi pendaftaran)', "
            "'competition', '2026-09-21', 'Jakarta', 'DKI Jakarta', 'Kegiatan simulasi untuk uji kuota', "
            "100, 100) RETURNING id").fetchone()["id"]

        # Guru peserta pelatihan (jumlah sesuai artikel) -> registrasi + poin.
        teacher_pool: list[int] = []
        regs, points = [], []
        for slug, _, kind, s, *_rest in EVENTS:
            n, prov = _rest[-2], _rest[-3]
            if kind != "training" or not n:
                continue
            ids = make_people(c, rng, "teacher", by_prov.get(prov, all_schools), n)
            teacher_pool += ids
            regs += [(ev_ids[slug], pid) for pid in ids]
            points += [(pid, "Mengikuti pelatihan", 100, ev_ids[slug]) for pid in ids]
        acts = [("Unggah bahan ajar", 200), ("Video pembelajaran", 500), ("Posting Instagram foto", 100),
                ("Posting Instagram video", 200), ("Mengadakan workshop", 1000)]
        for pid in teacher_pool:
            for _ in range(rng.randint(0, 6)):
                a, p = rng.choice(acts)
                points.append((pid, a, p, ev_ids["ctm-6"]))
        copy_rows(c, "registrations", ["event_id", "person_id"], regs)
        copy_rows(c, "teacher_points", ["person_id", "activity", "points", "event_id"], points)

        # PRISM 2025: siswa per sekolah nyata, nilai penyisihan, finalis 15/10 per sekolah.
        school_id = {r["name"]: r["id"] for r in c.execute(
            "SELECT id, name FROM schools WHERE province='DKI Jakarta'").fetchall()}
        score_rows = []
        for sname, lvl, n in PRISM_SCHOOLS:
            ids = make_people(c, rng, "student", [school_id[sname]], n, ["X", "XI", "XII"])
            prelim = sorted(((score(rng), pid) for pid in ids), reverse=True)
            score_rows += [(ev_ids["prism-2025-penyisihan"], pid, "penyisihan", s) for s, pid in prelim]
            finalists = prelim[: (10 if lvl == "SMK" else 15)]
            score_rows += [(ev_ids["prism-2025-final"], pid, "individu", score(rng, 70, 12))
                           for _, pid in finalists]

        # Sumatera Barat 2023: 2.811 siswa online dari 142 SMA + 59 SMK, 150 finalis.
        sumbar = by_prov["Sumatera Barat"][:201]
        ids = make_people(c, rng, "student", sumbar, 2811, ["X", "XI", "XII"])
        prelim = sorted(((score(rng, 55, 16), pid) for pid in ids), reverse=True)
        score_rows += [(ev_ids["sumbar-2023-penyisihan"], pid, "penyisihan", s) for s, pid in prelim]
        score_rows += [(ev_ids["sumbar-2023-final"], pid, "final", score(rng, 68, 12))
                       for _, pid in prelim[:150]]

        # Simulasi skala nasional (sintetis) untuk menguji rekap paralel.
        if args.extra > 0:
            sim = c.execute(
                "INSERT INTO events (slug, title, kind, start_date, location, description) VALUES "
                "('simulasi-nasional', 'Simulasi Skala Nasional (data sintetis)', 'competition', "
                "'2026-10-01', 'Online', 'Data sintetis untuk uji rekap paralel') RETURNING id"
            ).fetchone()["id"]
            ids = make_people(c, rng, "student", all_schools, args.extra, ["X", "XI", "XII"])
            score_rows += [(sim, pid, "penyisihan", score(rng)) for pid in ids]

        copy_rows(c, "scores", ["event_id", "person_id", "round", "score"], score_rows)
        backfill_reported(c)
        seed_stories(c)
        c.commit()

    # Leaderboard dan materialized view dihitung sekali di depan.
    from app import services
    with db.connect_direct() as c:
        events = [r["id"] for r in c.execute("SELECT DISTINCT event_id AS id FROM scores").fetchall()]
    for eid in events:
        services.rebuild_leaderboard(eid)
    services.refresh_teacher_points()
    db.close_pool()
    print(f"Seed selesai dalam {time.perf_counter() - t0:.1f} detik: "
          f"{len(EVENTS) + 1 + (1 if args.extra > 0 else 0)} kegiatan, {len(score_rows):,} nilai.")


if __name__ == "__main__":
    main()
