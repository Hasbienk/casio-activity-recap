# CASIO Activity Recap

Back end dan web app portofolio kegiatan CASIO Education Indonesia (pelatihan guru, kompetisi siswa, program poin guru), dibangun dengan teknik **parallel and distributed computing**.

> Prototipe tugas mata kuliah Parallel and Distributed Computing, Semester Ganjil 2026/2027.
> Data kegiatan (judul, tanggal, lokasi, jumlah peserta) diambil dari artikel publik CASIO dan tautannya disimpan di setiap kegiatan. **Nama orang dan nilai adalah data sintetis.**

## Fitur dan teknik PDC yang dipakai

| Fitur | Teknik PDC | File | Sesi |
| --- | --- | --- | --- |
| Upload foto, thumbnail dibuat di latar | Data parallelism: satu foto = satu tugas di `ProcessPoolExecutor` | `app/parallel/thumbnails.py`, `app/worker/runner.py` | S1, S4 |
| Antrian tugas yang bisa dikerjakan banyak worker/mesin | `FOR UPDATE SKIP LOCKED` di PostgreSQL | `app/worker/queue.py` | S2, S6 |
| Rekap nilai per provinsi dan sekolah | Chunk, hitung `Counter` lokal per proses, lalu gabung | `app/parallel/recap.py` | S3, S5 |
| Pendaftaran berkuota | Critical section atomic: satu `UPDATE ... WHERE seats_left > 0` | `app/services.py` | S6 |
| Input nilai banyak juri | Optimistic locking (kolom `version`) + riwayat perubahan | `app/services.py` | S6 |
| Counter views | `UPDATE views = views + 1` atomic | `app/services.py` | S6 |
| Leaderboard | Dihitung di depan oleh worker, tugas kembar dicegah `dedupe_key` | `app/services.py` | S3 |
| Poin guru | Materialized view, `REFRESH ... CONCURRENTLY` | `app/schema.sql` | S6 |
| Sertifikat PDF massal + verifikasi kode | Satu sertifikat = satu tugas paralel | `app/parallel/certificates.py` | S1, S4 |
| Privasi data anak (UU PDP Pasal 25) | Nama siswa tanpa izin orang tua ditampilkan sebagai inisial | `app/api.py` | - |
| Story kegiatan + video | Admin menulis cerita dengan foto dan video. Video diubah ke MP4 720p dan dibuatkan poster oleh worker paralel, satu video satu proses. Edit story memakai optimistic locking, feed memakai keyset pagination | `app/parallel/video.py`, `app/api.py` (`/api/stories`, `/api/media`) | S1, S4, S6 |
| Lab PDC | Demo race condition kuota: versi salah vs versi benar | `app/api.py` (`/api/lab/race`) | S6 |

## Demo online

Versi demo statis (GitHub Pages): https://hasbienk.github.io/casio-activity-recap/

Tampilannya sama dengan aplikasi utama. Datanya snapshot dari database, rekap paralel berjalan di browser dengan Web Worker, dan Lab kuota menyimulasikan pendaftaran serentak di browser. Fitur yang menulis data (unggah foto, input nilai, sertifikat PDF) hanya ada di versi server.

Memperbarui versi demo setelah tampilan atau data berubah:

```bash
uvicorn app.main:app --port 8000      # di terminal lain
python -m scripts.build_static        # menulis ulang folder docs/
```

## Arsitektur

```
Browser ──HTTP──> FastAPI (app/main.py, app/api.py)
                    │  jawab cepat, pekerjaan berat masuk antrian
                    ▼
               PostgreSQL ── tabel jobs (antrian, SKIP LOCKED)
                    ▲             data kegiatan, nilai, leaderboard, poin
                    │
            Worker (app/worker/runner.py)
            ProcessPoolExecutor: N proses
            ├─ thumbnail (satu foto per tugas)
            ├─ rekap paralel (chunk -> hitung -> gabung)
            ├─ sertifikat PDF massal
            └─ leaderboard, poin guru
```

Worker bisa berjalan **di dalam web app** (`EMBEDDED_WORKER=1`, untuk hosting gratis) atau **sebagai proses terpisah** di mesin mana pun (`python -m app.worker.runner`). Karena antrian memakai `SKIP LOCKED`, menambah worker tidak membuat tugas dikerjakan dua kali.

## Hasil benchmark

Diukur di mesin 2 core (Linux, Python 3.13, PostgreSQL 16). Jalankan ulang di laptopmu dan ganti angka ini.

**P1: thumbnail 24 foto 3000×2000** (`python -m scripts.bench_p1_thumbnails`)

| Worker | Waktu | Speedup | f (Amdahl) |
| --- | --- | --- | --- |
| 1 | 4,05 s | 1,00× | - |
| 2 | 2,26 s | 1,79× | 0,88 |

**P2: 3.000 pendaftar serentak, kuota 100** (`python -m scripts.bench_p2_quota_race`)

| Versi | Terdaftar (3 run) | Kelebihan |
| --- | --- | --- |
| Salah (cek lalu tulis) | 2.961 / 2.966 / 2.982 | sekitar 2.860 |
| Benar (UPDATE atomic) | 100 / 100 / 100 | 0 |

**P3: rekap 1.004.373 nilai** (`python -m scripts.bench_p3_recap`)

| Worker | Waktu | Speedup | f (Amdahl) |
| --- | --- | --- | --- |
| 1 | 5,51 s | 1,00× | - |
| 2 | 2,77 s | 1,99× | 0,99 |

Semua run menghasilkan output identik (hash thumbnail dan checksum rekap sama). Dengan 4 worker di mesin 2 core, speedup turun karena proses berebut core, sesuai Hukum Amdahl.

## Menjalankan di laptop (Windows, tanpa Docker)

1. Install **PostgreSQL 16** dari postgresql.org. Saat instalasi, catat password user `postgres`.
2. Buat database lewat SQL Shell (psql):
   ```sql
   CREATE USER casio WITH PASSWORD 'casio';
   CREATE DATABASE casio OWNER casio;
   ```
3. Di folder proyek:
   ```
   py -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements-dev.txt
   copy .env.example .env
   ```
4. Isi data dan jalankan:
   ```
   python -m scripts.seed
   uvicorn app.main:app --reload
   ```
5. Buka http://localhost:8000. Dokumentasi API otomatis ada di http://localhost:8000/docs.

Token admin default ada di `.env` (`ADMIN_TOKEN`). Masukkan di halaman **Admin** untuk unggah foto, input nilai, dan sertifikat.

## Menjalankan dengan Docker

```
docker compose up --build
```

Ini menjalankan PostgreSQL, web app, dan **dua worker terpisah** yang berbagi satu antrian, jadi kamu bisa melihat sistem terdistribusi bekerja.

## Tes dan benchmark

```
pytest -q                                          # 9 tes kebenaran, termasuk uji konkurensi
python -m scripts.bench_p1_thumbnails --photos 100
python -m scripts.bench_p2_quota_race --registrants 3000 --runs 5
python -m scripts.seed --reset --extra 1000000     # isi 1 juta nilai untuk P3
python -m scripts.bench_p3_recap --workers 1 2 4 8
```

## Deploy online ke Render

Lihat [docs/DEPLOY.md](docs/DEPLOY.md) untuk langkah lengkap. Ringkasnya: push repo ini ke GitHub, lalu di Render pilih **New > Blueprint** dan pilih repo. File `render.yaml` membuat database dan web service sekaligus.

Batasan paket gratis Render:
- Web service tidur setelah 15 menit tanpa akses; akses pertama setelahnya perlu sekitar 1 menit.
- File upload (foto, sertifikat) hilang saat service restart, karena disk-nya sementara. Untuk produksi, simpan di object storage (S3-compatible).
- Database gratis kedaluwarsa 30 hari setelah dibuat.
- CPU paket gratis kecil, jadi speedup di server gratis tidak mewakili hasil benchmark di laptop.

## Struktur proyek

```
app/
  main.py              FastAPI app + static files
  api.py               semua endpoint REST
  services.py          logika rawan race: kuota, nilai, counter, leaderboard
  schema.sql           skema PostgreSQL
  db.py, config.py     koneksi dan konfigurasi
  worker/queue.py      antrian SKIP LOCKED
  worker/runner.py     worker + ProcessPoolExecutor
  parallel/            thumbnail, rekap paralel, sertifikat
  static/              front end (HTML, CSS, JS tanpa build step)
scripts/               seed data, benchmark P1-P3
tests/                 pytest
docs/                  panduan deploy
```

## Endpoint utama

| Method | Path | Fungsi |
| --- | --- | --- |
| GET | `/api/events` | Daftar kegiatan (filter `kind`, `q`, `province`) |
| GET | `/api/events/{id}` | Detail kegiatan, menaikkan counter views |
| POST | `/api/events` | Buat kegiatan (admin) |
| POST | `/api/events/{id}/register` | Daftar dengan kuota atomic |
| POST | `/api/events/{id}/scores` | Simpan nilai dengan optimistic locking (admin) |
| GET | `/api/events/{id}/leaderboard` | Leaderboard yang sudah dihitung |
| POST | `/api/events/{id}/media` | Unggah foto, thumbnail diproses worker (admin) |
| POST | `/api/events/{id}/certificates` | Terbitkan sertifikat massal (admin) |
| GET | `/api/certificates/{code}` | Verifikasi sertifikat |
| POST | `/api/reports/recap` | Rekap paralel dengan N worker |
| GET | `/api/jobs/{id}` | Status tugas worker |
| POST | `/api/lab/race` | Demo race condition kuota |
| GET | `/api/search?q=` | Pencarian kegiatan, sekolah, orang |

## Tampilan

- Bahasa visual "kalkulator ilmiah di atas kertas grafik": latar kertas grafik, angka di layar LCD (font DSEG), tombol bergaya keycap.
- Beranda punya kalkulator interaktif (tekan tombolnya untuk melihat angka lain), linimasa kegiatan, peta sebaran peserta, dan histogram nilai.
- Setiap kegiatan punya sampul berupa grafik fungsi yang digambar otomatis.
- Leaderboard diperbarui otomatis setiap 4 detik, dengan animasi saat urutan berubah.
- Lab kuota menampilkan kursi yang terisi dan yang kebobolan.
- Font (Bricolage Grotesque, Plus Jakarta Sans, DSEG) dan ikon (Lucide) disimpan di `app/static`, jadi tidak bergantung pada CDN. Peta dari Natural Earth (domain publik).
- Logo CASIO: simpan file logo resmi dari tim CASIO sebagai `app/static/img/partner-logo.svg` (atau `.png`). Logo otomatis tampil di header dan footer.
- Foto kegiatan: unggah lewat tab Kelola di halaman kegiatan. Foto pertama otomatis jadi sampul kartu dan banner kegiatan itu.
