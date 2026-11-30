# Panduan Deploy ke Render (gratis)

Hasil akhir: aplikasi bisa dibuka siapa pun lewat link seperti `https://casio-activity-recap.onrender.com`.

Kamu yang membuat akun dan mengklik tombol deploy. Semua langkah di bawah dilakukan di browser.

## 1. Taruh kode di GitHub

1. Buka github.com, klik **New repository**.
2. Nama: `casio-activity-recap`. Pilih **Public** atau **Private**. Jangan centang "Add a README".
3. Klik **Create repository**.
4. Upload kode. Pilih salah satu:
   - **Paling mudah:** di halaman repo kosong, klik **uploading an existing file**, lalu seret semua isi folder `casio-activity-recap` (kecuali folder `.venv` dan file `.env`). Klik **Commit changes**.
   - **Dengan Git** (dari Command Prompt di folder proyek):
     ```
     git init
     git add .
     git commit -m "CASIO Activity Recap"
     git branch -M main
     git remote add origin https://github.com/USERNAME/casio-activity-recap.git
     git push -u origin main
     ```

Pastikan file `.env` **tidak** ikut terunggah. File ini sudah ada di `.gitignore`.

## 2. Buat akun Render

1. Buka render.com, klik **Get Started**, lalu **Sign up with GitHub**.
2. Izinkan Render membaca repo `casio-activity-recap`.

## 3. Deploy dengan Blueprint

1. Di Dashboard Render, klik **New** lalu **Blueprint**.
2. Pilih repo `casio-activity-recap`. Render membaca file `render.yaml`.
3. Render menampilkan dua sumber daya: database `casio-db` dan web service `casio-activity-recap`, keduanya paket **Free**. Klik **Apply** atau **Deploy Blueprint**.
4. Tunggu 3 sampai 6 menit. Status web service berubah menjadi **Live**.
5. Klik link `onrender.com` di halaman web service. Aplikasi terbuka dengan data seed.

## 4. Ambil token admin

Token admin dibuat acak oleh Render.

1. Buka web service, menu **Environment**.
2. Salin nilai `ADMIN_TOKEN`.
3. Di aplikasi, buka halaman **Admin**, tempel token, klik **Simpan token**.

Jangan bagikan token ini. Siapa pun yang punya token bisa mengubah data.

## Alternatif tanpa kartu: Render (manual) + database Neon

Blueprint Render bisa meminta kartu kredit untuk verifikasi. Jalur ini memakai database Neon yang gratis tanpa kartu, dan web service Render yang dibuat manual.

### A. Buat database di Neon
1. Buka neon.tech, klik **Sign up**, pilih **Continue with GitHub**.
2. Buat project: nama `casio-activity-recap`, Postgres versi terbaru, region **AWS Asia Pacific (Singapore)**.
3. Di dashboard project, klik **Connect**.
4. **Matikan** pilihan **Connection pooling**, lalu salin connection string-nya. Bentuknya seperti:
   `postgresql://neondb_owner:xxxx@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`
   Pastikan alamatnya **tidak** mengandung kata `-pooler`: rekap paralel memakai server-side cursor yang butuh koneksi langsung.

### B. Buat web service di Render
1. Di Render, klik **New**, lalu **Web Service** (bukan Blueprint).
2. Pilih repo `casio-activity-recap`.
3. Isi:
   - **Language:** Python 3
   - **Branch:** main
   - **Region:** Singapore
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `python -m scripts.seed && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Instance Type:** Free
4. Di **Environment Variables**, tambahkan:

   | Key | Value |
   | --- | --- |
   | `DATABASE_URL` | connection string dari Neon |
   | `ADMIN_TOKEN` | kata sandi admin buatanmu (panjang dan acak) |
   | `PYTHON_VERSION` | `3.12.8` |
   | `WORKER_PROCESSES` | `2` |
   | `DB_POOL_MAX` | `5` |
   | `EMBEDDED_WORKER` | `1` |

5. Di **Advanced**, isi **Health Check Path** dengan `/api/health`.
6. Klik **Deploy Web Service** dan tunggu sampai **Live**.

Catatan: database Neon gratis tidur setelah 5 menit tanpa akses dan bangun lagi otomatis saat ada permintaan, jadi akses pertama sedikit lebih lambat.

## 5. Kalau ada masalah

| Gejala | Penyebab | Solusi |
| --- | --- | --- |
| Halaman lama terbuka (sekitar 1 menit) | Web service gratis tidur setelah 15 menit tanpa akses | Normal. Buka sekali sebelum presentasi |
| Foto atau sertifikat hilang | Disk paket gratis sementara, hilang saat restart | Unggah ulang; untuk produksi pakai object storage |
| Database tidak bisa diakses setelah sebulan | Database gratis kedaluwarsa 30 hari | Buat database gratis baru, lalu deploy ulang (seed otomatis) |
| Build gagal | Lihat tab **Logs** | Kirim isi log ke tim |

## Menjalankan worker terpisah (opsional, paket berbayar)

Untuk menunjukkan sistem terdistribusi sungguhan, set `EMBEDDED_WORKER=0` di web service, lalu buat **Background Worker** dengan perintah:

```
python -m app.worker.runner
```

Background Worker di Render tidak termasuk paket gratis. Alternatif gratisnya: jalankan worker tambahan di laptop yang terhubung ke database Render (pakai **External Database URL**). Worker di laptop dan di server berbagi satu antrian.

Worker di laptop tidak bisa membaca file foto yang tersimpan di server, jadi batasi ke tugas yang hanya butuh database:

```
set DATABASE_URL=<External Database URL dari Render>
set WORKER_KINDS=recap,leaderboard,teacher_points
python -m app.worker.runner
```
