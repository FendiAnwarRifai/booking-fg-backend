# Photography Booking System — REST API (`server/`)

Backend REST API untuk sistem booking sesi fotografi menggunakan **Node.js**, **Express.js**, **PostgreSQL**, dan **Sequelize ORM**.

---

## Tech Stack

- **Runtime & Framework**: Node.js, Express.js
- **Database & ORM**: PostgreSQL + **Sequelize** (`sequelize`, `pg`, `pg-hstore`, `sequelize-cli`)
- **Auth & Keamanan**: JWT (`jsonwebtoken`), `bcryptjs`, `helmet`, `cors`, `express-rate-limit`
- **Validasi**: `zod` + validator form dinamis per kategori
- **Invoice PDF, Export Excel & Email**: `pdfkit`, `exceljs`, `nodemailer`
- **Upload & Optimasi Gambar**: `multer` (memoryStorage, maks. 5 MB) + `sharp` (auto-convert semua upload ke **WebP**) + **Cloudinary** (otomatis aktif saat env Cloudinary diisi, fallback ke `uploads/` saat local dev)
- **Utilitas**: `lodash`, `dayjs` (locale `id`, timezone `Asia/Jakarta`)

---

## Prasyarat

- Node.js v18+
- PostgreSQL 16 (bisa dijalankan via `docker compose up -d` dari root project)

---

## Instalasi & Menjalankan

```bash
# 1. Salin file environment
cp .env.example .env       # Windows CMD/PowerShell: copy .env.example .env

# 2. Install dependency
npm install

# 3. Jalankan migrasi Sequelize
npm run migrate

# 4. Isi data sample (idempotent, sekaligus generate placeholder QRIS & logo)
npm run seed

# 5. Jalankan server development (http://localhost:4000)
npm run dev
```

---

## Daftar NPM Scripts

| Script | Perintah | Keterangan |
|---|---|---|
| `npm run dev` | `nodemon src/server.js` | Menjalankan server dev dengan auto-reload |
| `npm start` | `node src/server.js` | Menjalankan server production |
| `npm run migrate` | `sequelize-cli db:migrate` | Menjalankan semua migration Sequelize |
| `npm run migrate:down` | `sequelize-cli db:migrate:undo` | Rollback migration terakhir |
| `npm run migrate:undo:all` | `sequelize-cli db:migrate:undo:all` | Rollback seluruh migration (reset skema) |
| `npm run seed` | `node seeds/seed.js` | Mengisi ulang data sample via Sequelize |
| `npm run lint` | `eslint src seeds migrations` | Cek kualitas kode dengan ESLint |
| `npm run format` | `prettier --write ...` | Format kode otomatis dengan Prettier |

---

## Environment Variables (`.env`)

```env
PORT=4000
DATABASE_URL=postgres://postgres:postgres@localhost:5432/photo_booking
JWT_SECRET=ganti_dengan_secret_panjang_minimal_32_karakter
JWT_EXPIRES_IN=1d
# Mode autentikasi client: password | google | both
AUTH_MODE=password
GOOGLE_CLIENT_ID=
CLIENT_URL=http://localhost:5173
ADMIN_URL=http://localhost:5174
SERVER_PUBLIC_URL=http://localhost:4000
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_USER=
SMTP_PASS=
MAIL_FROM="Studio Foto <no-reply@studio.test>"
TZ=Asia/Jakarta
AUTO_SYNC_SCHEMA=true
```

> Saat development dengan `docker compose up -d`, email invoice akan tertangkap di **Mailpit UI** (`http://localhost:8025`). Jika `SMTP_HOST` dikosongkan, email dicatat ke console (`jsonTransport`).

---

## Struktur Folder

```
server/
├── .sequelizerc                # Konfigurasi path Sequelize CLI
├── .env.example
├── package.json
├── migrations/                 # Sequelize migrations (db:migrate)
├── seeds/
│   └── seed.js                 # Seeder idempotent menggunakan model Sequelize
├── uploads/                    # File statis (disajikan di /uploads/*)
│   ├── qris/
│   ├── logos/
│   ├── proofs/
│   └── posters/
└── src/
    ├── app.js                  # Express app, middleware, routes
    ├── server.js               # Entrypoint + sequelize.authenticate()
    ├── config/
    │   ├── env.js              # Loader environment variables
    │   ├── db.js               # Instance Sequelize + helper withTransaction()
    │   └── sequelize.config.js # Config untuk sequelize-cli
    ├── models/                 # 11 Model Sequelize + asosiasi
    │   ├── index.js
    │   ├── User.js
    │   ├── Category.js
    │   ├── CategoryPackage.js
    │   ├── CategoryFormField.js
    │   ├── Event.js
    │   ├── EventDate.js
    │   ├── EventSlot.js
    │   ├── BlockedDate.js
    │   ├── Booking.js
    │   ├── Payment.js
    │   └── Setting.js
    ├── middlewares/            # auth, validate, error, upload, rateLimit
    ├── routes/                 # auth, public, client, admin
    ├── controllers/
    ├── services/               # slot, booking, invoice, export, storage, mail, database, seed
    ├── pdf/                    # invoiceRenderer.js (PDFKit)
    └── utils/                  # format, bookingCode, dynamicForm
```

---

## Akun Sample (`npm run seed`)

| Role | Email | Password |
|---|---|---|
| `admin` | `admin@studio.test` | `Admin123!` |
| `client` | `rina@example.com` | `Client123!` |
| `client` | `dika@example.com` | `Client123!` |

---

## Ringkasan Endpoint (`/api`)

Format response standar:
```json
{ "success": true, "data": {}, "message": "OK" }
```

### Health & Auth
- `GET /api/health` — Cek status API
- `GET /api/auth/config` — Mengambil konfigurasi mode autentikasi client (`auth_mode`, `google_enabled`, `google_client_id`)
- `POST /api/auth/register` — Registrasi akun client (dinonaktifkan bila `AUTH_MODE=google`)
- `POST /api/auth/login` — Login (`role` opsional: `client` / `admin`; role `admin` tetap dapat login dengan email/password meskipun `AUTH_MODE=google`)
- `POST /api/auth/google` — Login / auto-register client menggunakan Google ID Token (`credential`)
- `GET /api/auth/me` — Profil user aktif (Bearer JWT)
- `PATCH /api/auth/me` — Ubah nama, telepon, atau password (akun Google tanpa password lokal tidak menggunakan ubah password)

### Public (Tanpa Login)
- `GET /api/public/categories` — Daftar kategori aktif beserta paket harga & `min_price`
- `GET /api/public/categories/:slug` — Detail kategori + `packages` & `form_fields` aktif
- `GET /api/public/categories/:slug/events` — Daftar event aktif untuk kategori `EVENT_SLOT`
- `GET /api/public/events/:id/dates` — Daftar tanggal aktif & sisa kuota
- `GET /api/public/event-dates/:id/slots` — Daftar slot jam & status penuh
- `GET /api/public/categories/:slug/unavailable-dates?month=YYYY-MM` — Tanggal blokir / penuh untuk `DATE_LOCATION`
- `GET /api/public/settings/payment` — Info QRIS, bisnis, dan aturan booking

### Client (JWT role `client`)
- `POST /api/bookings` — Buat booking dengan `package_id` (transaksi Sequelize + row-level lock anti double-booking, auto kirim email PDF)
- `GET /api/bookings` — Riwayat booking milik sendiri (`?status=`)
- `GET /api/bookings/:id` — Detail booking milik sendiri
- `POST /api/bookings/:id/invoice-token` — Buat signed download token sementara (60 detik) untuk download langsung / IDM
- `GET /api/bookings/:id/invoice.pdf` — Download invoice PDF (mendukung Bearer JWT maupun `?dl_token=...`)
- `POST /api/bookings/:id/resend-invoice` — Kirim ulang email invoice PDF
- `POST /api/bookings/:id/payment-proof` — Upload bukti transfer QRIS (`multipart/form-data`, field `file`, auto-WebP)
- `PATCH /api/bookings/:id/cancel` — Batalkan booking (khusus status `PENDING`, kuota slot otomatis kembali)

### Admin (JWT role `admin`, prefix `/api/admin`)
- `GET /dashboard` — Ringkasan KPI, distribusi status, booking terbaru
- `GET/POST/PUT/DELETE /categories` — CRUD kategori
- `GET/POST/PUT/DELETE /categories/:id/packages` & `PATCH /categories/:id/packages/reorder` — CRUD paket harga bertingkat (harga aktif, harga coret/promo, checklist benefit, *Most Popular*)
- `GET/POST/PUT/DELETE /categories/:id/fields` & `PATCH /categories/:id/fields/reorder` — Form Builder dinamis (`text`, `textarea`, `number`, `select`, `checkbox`, `tel`, `email`, `url`)
- `GET/POST/PUT/DELETE /events` — CRUD event
- `GET/POST/PUT/DELETE /events/:id/dates` — Kelola tanggal event (otomatis generate/rekonsiliasi slot)
- `GET /event-dates/:id/slots` & `PATCH /event-dates/:id/slots/:slotId` — Kelola kapasitas & aktif/nonaktif per slot
- `GET/POST/DELETE /blocked-dates` — Kelola tanggal blokir
- `GET /bookings`, `GET /bookings/:id`, `PATCH /bookings/:id/status`
- `GET /bookings/export.xlsx` (alias `/bookings/export-excel`) — Export laporan Excel 2-sheet (*Data Booking* + *Ringkasan & Rekap Slot Event*) dengan filter `period` (`all`, `today`, `week`, `month`, `half_year`, `year`, `custom`), `date_from`, `date_to`, `category_id`, `event_id`, `status`, `payment_status`
- `POST /bookings/:id/invoice-token` & `GET /bookings/:id/invoice.pdf` — Download invoice PDF (Bearer JWT / `?dl_token=...`)
- `PATCH /payments/:id` — Verifikasi pembayaran (`PAID` / `REJECTED` / `UNPAID`)
- `GET /settings`, `GET/PUT /settings/:key`, `POST /settings/invoice_template/preview` — Pengaturan bisnis, QRIS, aturan booking & preview PDF template invoice
- `POST /uploads/:type` — Upload aset (`qris`, `logo`, `poster`; field `file`, auto-convert WebP ke lokal/Cloudinary)
- `GET /clients` — Daftar klien beserta ringkasan booking & total pembayaran
- `GET /database/status` — Inspeksi status 11 model Sequelize terhadap skema PostgreSQL & file migrasi (`SequelizeMeta`)
- `POST /database/sync` — Sinkronisasi skema non-destruktif (buat tabel baru, tambah kolom baru, selaraskan tipe aman, catat/jalankan migrasi tertunda, dan skip yang sudah sesuai tanpa hapus data)
- `POST /database/seed-sample` — Sisipkan data sample secara non-destruktif (lewati entri yang sudah ada)
- `POST /database/clean-sample` — Bersihkan hanya data sample secara selektif (opsi `include_categories`, tetap melindungi data asli & akun admin)

---

## Deploy ke Vercel + Supabase + Cloudinary

Backend ini sudah dilengkapi `api/index.js` dan `vercel.json`, sehingga bisa langsung di-deploy sebagai repository mandiri di Vercel (Root Directory biarkan default `.`).

> Folder `uploads/` di-ignore di `.gitignore` karena hanya dipakai saat development lokal. Di Vercel/production, semua upload otomatis diarahkan ke **Cloudinary**.

### 1. Database (Supabase)
- Buat project PostgreSQL di Supabase.
- Jalankan migrasi & seed sekali dari lokal (arah `DATABASE_URL` ke **Direct / Session Pooler** Supabase dengan `DB_SSL=true`):
  ```bash
  npm run migrate
  npm run seed
  ```
- Di Environment Variables Vercel (`server`), gunakan **Transaction Pooler URL** Supabase (port `6543`) + `DB_SSL=true`.

### 2. Penyimpanan Gambar (Cloudinary + Auto-WebP)
- Semua gambar yang diunggah (**bukti TF**, **logo**, **QRIS**, **poster**) otomatis dikonversi ke **WebP** agar ringan di website (QRIS pakai *lossless WebP* agar tetap tajam saat di-scan; Invoice PDF & tombol Download QRIS otomatis mengonversi ke PNG agar 100% kompatibel dengan PDFKit dan semua aplikasi m-banking/e-wallet).
- Isi 3 env berikut di Vercel (`server`):
  - `CLOUDINARY_CLOUD_NAME`
  - `CLOUDINARY_API_KEY`
  - `CLOUDINARY_API_SECRET`
  - `CLOUDINARY_FOLDER=photo-booking` *(opsional)*
- Di local dev, cukup kosongkan env Cloudinary — file WebP akan tersimpan lokal di `server/uploads/`.

### 3. Google Sign-In Opsional (`AUTH_MODE` & `GOOGLE_CLIENT_ID`)
- Atur mode login/register client cukup dari env backend (`server/.env` atau Vercel Environment Variables):
  - `AUTH_MODE=password` *(default)*: login & daftar pakai email + password.
  - `AUTH_MODE=google`: halaman `/login` & `/register` di client otomatis berubah ke tombol **Google Sign-In** saja (akun client otomatis dibuat saat pertama kali masuk; admin tetap bisa login ke Admin Panel memakai email/password).
  - `AUTH_MODE=both`: menampilkan Google Sign-In sekaligus form email/password.
- Cara mendapatkan `GOOGLE_CLIENT_ID`:
  1. Buka **Google Cloud Console → APIs & Services → Credentials → Create Credentials → OAuth client ID** (Application type: **Web application**).
  2. Pada **Authorized JavaScript origins**, tambahkan origin aplikasi client Anda, misalnya `http://localhost:5173` dan `https://client-anda.vercel.app`.
  3. Salin **Client ID** ke `GOOGLE_CLIENT_ID=...` di `server`.
  4. Jalankan `npm run migrate` agar kolom `google_id`, `auth_provider`, `avatar_url`, dan nullable `password_hash` diterapkan ke tabel `users`.

### 4. Auto-Sync Skema Non-Destruktif (`AUTO_SYNC_SCHEMA`)
- Secara default (`AUTO_SYNC_SCHEMA=true`), server otomatis memeriksa & menyinkronkan tabel/kolom baru dari model Sequelize serta merekonsiliasi `SequelizeMeta` sekali pada saat cold start. Tabel/kolom yang sudah sesuai dilewati tanpa error maupun kehilangan data, sehingga halaman web tetap berjalan lancar meski ada model/kolom tambahan sebelum `npm run migrate` dijalankan manual.
- Admin juga dapat memicu sync, melihat status model & migrasi, mengisi data sample (*merge*), dan membersihkan data sample melalui **Admin Panel → Database (`/database`)**.

### 5. Environment Variables Wajib di Vercel
- **Project `server`** (Root Directory: `server`):
  `DATABASE_URL`, `DB_SSL=true`, `JWT_SECRET`, `AUTH_MODE` (`password` / `google` / `both`), `GOOGLE_CLIENT_ID` *(jika pakai Google)*, `CLIENT_URL=https://client-anda.vercel.app`, `ADMIN_URL=https://admin-anda.vercel.app`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, serta SMTP production (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`). Untuk timezone, `TZ` (atau `APP_TZ`) default-nya otomatis aman ke `Asia/Jakarta` meskipun runtime Vercel mengisi `TZ=:UTC`.
- **Project `client`** (Root Directory: `client`):
  `VITE_API_URL=https://api-anda.vercel.app/api`
- **Project `admin`** (Root Directory: `admin`):
  `VITE_API_URL=https://api-anda.vercel.app/api`

---

## Troubleshooting

- **Gagal konek PostgreSQL**: pastikan service PostgreSQL aktif dan `DATABASE_URL` di `server/.env` sesuai (database `photo_booking` sudah dibuat).
- **Reset database dari nol**:
  ```bash
  npm run migrate:undo:all
  npm run migrate
  npm run seed
  ```
- **Error `RangeError: Invalid time zone specified: :UTC` di Vercel**: terjadi jika runtime serverless mengatur `TZ=:UTC` (format POSIX yang ditolak `Intl`/`dayjs`). Server sudah otomatis menormalkan `TZ` (atau `APP_TZ`) ke `Asia/Jakarta` jika bernilai `:UTC` atau tidak valid; Anda tetap dapat menyetel `APP_TZ=Asia/Jakarta
AUTO_SYNC_SCHEMA=true` secara eksplisit di Vercel bila diperlukan.
- **Error PowerShell `running scripts is disabled` saat menjalankan `npm`**: jalankan via `npm.cmd` (mis. `npm.cmd run migrate`).

---

## Lisensi

**All Rights Reserved** — Lihat [LICENSE](./LICENSE). Kode sumber ditampilkan hanya untuk referensi/portofolio; dilarang menyalin, memodifikasi, mendistribusikan, atau menggunakan untuk keperluan apa pun tanpa izin tertulis dari pemilik hak cipta.
