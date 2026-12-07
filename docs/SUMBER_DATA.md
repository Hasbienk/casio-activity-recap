# Sumber data Activity Recap

Backend ini adalah tempat menyimpan data, bukan tempat mencarinya. Datanya diisi dari tiga sumber.

## 1. Dari CASIO langsung (paling utama)

Minta ke tim CASIO Education Indonesia saat pertemuan:

| Yang diminta | Dipakai untuk | Format yang paling mudah |
| --- | --- | --- |
| Daftar kegiatan 2022 sampai sekarang (nama, tanggal, kota, mitra, jumlah peserta) | Tabel `events`, linimasa, peta | Excel atau Google Sheets |
| Foto dan video asli tiap kegiatan | Galeri, story, sampul kegiatan | Folder Google Drive per kegiatan |
| Daftar peserta dan nilai lomba | Leaderboard, sertifikat, rekap paralel | Excel per kegiatan |
| Logo resmi dan panduan pemakaiannya | Header dan footer | SVG atau PNG transparan |
| Izin tertulis memakai foto, video, dan logo | Lampiran laporan | Email atau surat singkat |

Foto dan video dari CASIO lebih baik daripada mengambil dari media sosial: resolusinya asli, tidak ada watermark, dan izinnya jelas. Untuk foto yang menampilkan siswa, tanyakan apakah sudah ada persetujuan orang tua (UU PDP Pasal 25).

## 2. Sumber publik (untuk data awal dan cek silang)

- Blog CASIO Indonesia untuk guru, bagian Education Events dan EDU-Port Project:
  https://www.casio.com/id/scientific-calculators/blogs-for-teachers/
  Sumber nama, tanggal, lokasi, dan jumlah peserta 17 kegiatan yang sudah ada di `scripts/seed.py`.
- Instagram resmi CASIO Education Indonesia: @casioedu_id
  Banyak artikel blog menulis "lihat acara selengkapnya di Instagram @casioedu_id". Berguna untuk mengecek foto dan video apa saja yang ada, lalu minta file aslinya ke CASIO.

## 3. Diisi CASIO sendiri lewat aplikasi (setelah online)

Ini cara yang diminta CASIO: setelah kegiatan, admin CASIO membuka menu **Cerita**, lalu **Tulis cerita**, mengisi judul dan isi, memilih kegiatan, melampirkan foto dan video, lalu **Terbitkan cerita**.

- Foto: JPG, PNG, WebP sampai 15 MB per file.
- Video: MP4, MOV (iPhone), WebM sampai 300 MB per file. Worker mengubahnya ke MP4 720p dan membuat poster secara paralel, jadi video bisa diputar ringan di HP.
- Batas ukuran bisa diubah lewat environment variable `MAX_UPLOAD_MB` dan `MAX_VIDEO_MB`.

## API yang dipakai

| Method | Endpoint | Fungsi |
| --- | --- | --- |
| POST | `/api/media` | Unggah foto atau video (form-data `files`, opsional `event_id`). Butuh token admin. |
| GET | `/api/media/{id}` | Status pemrosesan (`queued`, `ready`, `failed`) |
| GET | `/api/stories` | Feed story terbit. Halaman berikutnya: `before` dan `before_id` dari story terakhir |
| GET | `/api/stories/{id}` | Detail story beserta foto dan video |
| POST | `/api/stories` | Buat story (`title`, `body`, `event_id`, `media_ids`, `status`: `published` atau `draft`) |
| PATCH | `/api/stories/{id}` | Ubah story, wajib menyertakan `expected_version`. Jika admin lain sudah menyimpan duluan, jawabannya 409 |
| DELETE | `/api/stories/{id}` | Hapus story |

Dokumentasi lengkap dan bisa dicoba langsung ada di `/docs` setelah server berjalan.

## Catatan penyimpanan

Hosting gratis biasanya punya disk sementara: file foto dan video bisa hilang saat server dijalankan ulang. Untuk dipakai sungguhan oleh CASIO, simpan file di object storage (misalnya Cloudflare R2 atau S3) atau server milik CASIO. Data teks (kegiatan, story, nilai) aman karena tersimpan di database Neon.
