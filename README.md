# Hanin Cooking

Hanin Cooking adalah aplikasi pemesanan makanan berbasis web/PWA. Aplikasi ini
menyediakan katalog dan checkout untuk pelanggan, layar antrean dapur di `/dapur`,
serta panel operasional di `/admin`.

## 1. Gambaran Umum & Arsitektur Sistem

### Teknologi

- **Backend:** Rust 2021, Axum 0.7, Tokio, SQLx 0.8, SQLite, dan Serde.
- **Notifikasi:** Web Push dengan kunci VAPID melalui `sad-web-push`; suara dan
  getar di halaman juga ditangani browser.
- **Frontend:** HTML, Vanilla JavaScript (skrip global berurutan, bukan bundler),
  CSS modular, dan Service Worker PWA.
- **Penyajian:** Axum melayani API dan berkas statis dari `web/` pada port 3000.

### Alur aplikasi

1. Browser memuat `web/index.html`, stylesheet, dan skrip di `web/css/` serta
   `web/js/`. `state.js` menentukan route dari path (`/`, `/dapur`, `/admin`)
   dan menyimpan sebagian state di `localStorage`.
2. `api.js` mengirim permintaan JSON ke Axum. Backend membaca dan menulis SQLite
   melalui pool SQLx; URL database adalah relatif terhadap working directory
   proses (`sqlite:hanin_cooking.db?mode=rwc`).
3. Pelanggan dapat memesan tanpa akun atau masuk/daftar sebagai `customer`.
   Login menghasilkan token Bearer acak yang berlaku selama 30 hari dan
   disimpan di tabel `user_sessions`. `apiFetch` mengirim token pada request
   berikutnya. Semua `/api/admin/*` wajib ber-role `admin`; perubahan status
   order hanya untuk `staff` atau `admin`. Profil dan voucher milik pengguna juga dicocokkan
   dengan sesi server, bukan hanya `user_id` dari browser.
4. Perubahan pesanan diterbitkan melalui `OrderBroadcaster` di memori backend
   dan diambil dengan polling panjang `GET /api/orders/events?last_seq=...`.
   Ini **bukan SSE**; permintaan menunggu hingga ada perubahan atau sekitar
   25 detik. Server mengirim semua event hanya kepada staff/admin, event milik
   akun kepada pelanggan yang masuk, dan event order-ID tertentu kepada tamu.
   Event tidak persisten dan sequence kembali saat server dimulai ulang.
5. Jika VAPID dikonfigurasi dan browser memberi izin, Web Push mengirim notifikasi
   latar untuk pesanan baru kepada staf/admin serta perubahan status pesanan
   kepada pelanggan. Notifikasi saat halaman terbuka juga dapat memakai suara,
   getar, dan notifikasi browser.

> Token sesi disimpan di `localStorage` browser, sehingga perlindungan XSS tetap
> penting. Kredensial akun awal seed berada di `backend/src/db.rs`; ganti sebelum
> membuka aplikasi ke jaringan publik.

## 2. Peta Struktur & Penjelasan Backend (`backend/`)

### Berkas dan modul

| File | Tujuan dan bagian penting |
| --- | --- |
| `backend/Cargo.toml` | Manifest crate Rust, edition 2021. Dependensi langsung mencakup Axum/Tokio, SQLx SQLite, Serde/JSON, Chrono, UUID, Base64, `sad-web-push`, `tower-http`, dan `url`. |
| `backend/Cargo.lock` | Mengunci versi dependency hasil resolusi Cargo; jangan mengedit manual. |
| `backend/src/main.rs` | Titik masuk server: membuat folder `../web/uploads`, memuat konfigurasi VAPID, membuka pool SQLite, memanggil `init_database`, menyusun `AppState` dan semua route. Route admin memakai middleware admin; perubahan status order memakai middleware staff/admin. |
| `backend/src/auth.rs` | Membuat dan memvalidasi sesi Bearer berbatas 30 hari, middleware otorisasi role, serta endpoint logout untuk mencabut sesi. |
| `backend/src/models.rs` | State aplikasi (`AppState`), `OrderBroadcaster`/event, `PushConfig`, konstanta kolom order, record SQLite, serta DTO request/response seperti `CreateOrderRequest`, `UpdateStoreRequest`, dan `FinanceSummary`. |
| `backend/src/db.rs` | `init_database`: membuat tabel `store_settings`, `users`, `user_sessions`, `push_subscriptions`, `menus`, `vouchers`, `orders`, dan `order_items`; mencoba migrasi kolom tambahan untuk database lama; mengisi pengaturan awal serta akun admin/staf dan menu contoh jika tabel terkait kosong. Tidak memakai migration framework terpisah. |
| `backend/src/utils.rs` | Helper waktu WIB (`now_wib`, `now_wib_rfc3339`, `today_wib_date`), dekoder Base64, pemuatan pengaturan toko, evaluasi voucher, dan penggabungan item ke record order. |
| `backend/src/push.rs` | Memuat konfigurasi VAPID (`VAPID_PRIVATE_KEY_PATH`, `VAPID_SUBJECT`), menyimpan `PUSH_CONFIG`, memvalidasi endpoint push, menangani langganan, dan mengirim notifikasi order/status. Unit test allowlist endpoint juga berada di sini. |
| `backend/src/handlers_public.rs` | Handler health, status toko/menu, voucher, autentikasi/profil pelanggan, stream event order, pembuatan dan pembacaan order, serta perubahan status. |
| `backend/src/handlers_admin.rs` | Handler pengaturan toko, unggah aset, CRUD menu/voucher/order/pelanggan/staf, dan ringkasan keuangan. |

Tabel utama SQLite:

- `users`: akun dan role (`customer`, `staff`, `admin`), PIN, alamat, dan stamp.
- `user_sessions`: token sesi Bearer dan waktu kedaluwarsanya; dipakai untuk
  otorisasi server-side.
- `menus`: katalog, harga/modal, ketersediaan, dan kuota harian.
- `orders` dan `order_items`: pesanan, status pembayaran/proses, nilai order,
  voucher, dan rincian item.
- `vouchers`: kode, jenis/nilai diskon, minimum belanja, batas harian, dan status.
- `store_settings`: pasangan key/value untuk operasional, pengumuman, QRIS,
  suara, notifikasi, dan pengaturan stamp.
- `push_subscriptions`: endpoint serta kunci langganan browser; kolom
  `order_id` juga mengaitkan notifikasi untuk order tamu.

### Endpoint API

Semua endpoint berikut didaftarkan di router `main.rs`. `:id` adalah parameter
path. Daftar ini menggambarkan route yang benar-benar tersedia di backend.

| Method | Path | Modul / fungsi |
| --- | --- | --- |
| `GET` | `/api/health` | `handlers_public::health_check` |
| `GET` | `/api/store` | `handlers_public::get_store_status` |
| `GET` | `/api/menus` | `handlers_public::get_all_menus` |
| `POST` | `/api/vouchers/validate` | `handlers_public::validate_voucher` |
| `GET` | `/api/push/vapid-public-key` | `push::get_push_public_key` |
| `POST` | `/api/push/subscribe` | `push::subscribe_push` |
| `POST` | `/api/auth/register` | `handlers_public::register_customer` |
| `POST` | `/api/auth/login` | `handlers_public::login_user` |
| `POST` | `/api/auth/logout` | `auth::logout_session` |
| `GET` | `/api/vouchers/auto` | `handlers_public::list_auto_vouchers` |
| `GET`, `PUT` | `/api/users/:id` | `get_user_profile`, `update_user_profile` |
| `GET`, `POST` | `/api/orders` | `list_orders`, `create_order` |
| `GET` | `/api/orders/events?last_seq=...` | `wait_order_events` (akses event difilter server; tamu dapat mengirim `order_ids`) |
| `GET` | `/api/orders/:id` | `get_order_detail` (akun sendiri atau ID order tamu) |
| `PUT` | `/api/orders/:id/status` | `update_order_status` (staff/admin) |
| `GET`, `POST` | `/api/orders/:id/payment-proof` | `payments::get_payment_proof`, `upload_payment_proof` (bukti QRIS; akses pemilik pesanan atau staff/admin) |
| `PUT` | `/api/admin/store` | `update_store_status` (admin) |
| `POST` | `/api/admin/upload` | `upload_asset` |
| `POST` | `/api/admin/menus` | `create_menu` |
| `PUT`, `DELETE` | `/api/admin/menus/:id` | `update_menu`, `delete_menu` |
| `GET`, `POST` | `/api/admin/vouchers` | `list_vouchers`, `create_voucher` |
| `PUT`, `DELETE` | `/api/admin/vouchers/:id` | `update_voucher`, `delete_voucher` |
| `DELETE` | `/api/admin/orders` | `delete_all_orders` |
| `DELETE` | `/api/admin/orders/:id` | `delete_single_order` |
| `GET` | `/api/admin/customers` | `list_customers_for_admin` |
| `PUT`, `DELETE` | `/api/admin/customers/:id` | `admin_update_customer`, `admin_delete_customer` |
| `GET`, `POST` | `/api/admin/staff` | `list_staff`, `create_staff` |
| `DELETE` | `/api/admin/staff/:id` | `delete_staff` |
| `GET` | `/api/admin/finance` | `get_finance_summary` |
| `GET`, `DELETE` | `/api/admin/payment-proofs` | `payments::list_payment_proofs`, `delete_all_payment_proofs` |
| `DELETE` | `/api/admin/payment-proofs/:order_id` | `payments::delete_payment_proof` |

Seluruh endpoint `/api/admin/*` memerlukan `Authorization: Bearer <token>`
untuk sesi akun ber-role `admin`. Pembacaan order lengkap memerlukan sesi
internal; pelanggan hanya dapat membaca riwayat akun sendiri.

Unggahan disimpan di `web/uploads/` dan disajikan pada `/uploads/...`.

Bukti pembayaran QRIS disimpan terpisah di `backend/payment_proofs/` (tidak disajikan sebagai file statis,
hanya lewat `GET /api/orders/:id/payment-proof` dengan pengecekan akses). Satu bukti per pesanan;
konfirmasi `payment_status = paid` untuk QRIS ditolak bila bukti belum ada, dan pesanan QRIS tidak bisa
`completed` sebelum terkonfirmasi. Admin dapat menghapus bukti satu per satu atau semua dari server.

## 3. Peta Struktur & Penjelasan Frontend (`web/`)

### Berkas utama

| File | Fungsi |
| --- | --- |
| `web/index.html` | Shell SPA utama, mount aplikasi, navbar pelanggan, toast, serta pemuatan CSS dan JavaScript. Urutan skrip penting karena semuanya memakai global bersama. |
| `web/manifest.webmanifest` | Metadata PWA: nama, start URL `/`, scope, mode standalone, orientasi portrait, warna tema, dan ikon SVG data URI. |
| `web/sw.js` | Mendaftarkan cache shell, menghapus cache versi lama, tidak meng-cache API, melayani fallback saat offline, serta menangani push dan klik notifikasi. |
| `web/icon.svg` | Ikon SVG yang dipakai Service Worker untuk notifikasi dan halaman HTML di subfolder. |
| `web/admin/index.html`, `web/dapur/index.html` | Salinan shell HTML internal dengan CSS modular dan urutan JavaScript yang diselaraskan dengan shell utama. |
| `web/uploads/` | Aset unggahan yang disajikan backend; bukan source code. |

### CSS (`web/css/`)

| File | Komponen yang diatur |
| --- | --- |
| `base.css` | Variabel warna, tipografi dasar, reset box sizing, `.app-shell`, `.mono`, dan `.hidden`. |
| `layout-nav.css` | Banner notifikasi, header toko, status/pengumuman, switch antar/ambil, dan bottom navigation kaca beserta indikator dan badge riwayat. |
| `menu-cart.css` | Sticky search/kategori, chip kategori (termasuk tab admin), daftar dan kartu menu, kuota, stepper, catatan item, serta floating cart. |
| `history-profile.css` | Kartu order/tracker, nomor antrean, progress status, pemisah tanggal, kartu member, dan stamp. |
| `modals-forms.css` | Bottom sheet dan modal QRIS, form, input/select, baris checkout/voucher, tombol, serta toast. |
| `staff-admin.css` | Dropzone unggah, topbar staf, statistik, kartu order admin, dan badge status. |

### JavaScript (`web/js/`)

Semua file dimuat sebagai skrip biasa, bukan ES module. `web/index.html` memuatnya
berurutan: `state.js` → `api.js` → `cart-checkout.js` →
`customer-auth-profile.js` → `customer-menu.js` → `customer-history.js` →
`customer-checkout-modals.js` → `staff-kitchen.js` → `admin-catalog.js` →
`admin-store-settings.js` → `admin-dashboard.js` → `main.js`.

| File | State, fungsi, dan alur UI |
| --- | --- |
| `state.js` | Menentukan `API_BASE`, key `localStorage`, route, dan objek global `state` (akun, toko, menu, keranjang, order, checkout, admin, dan notifikasi). Berisi navigasi, format/escaping, toast, suara/getar, permintaan izin notifikasi, langganan Web Push staf, dan long-poll event internal. |
| `api.js` | `apiFetch` mengirim token Bearer sesi, menangani JSON/error, membaca dan mengompres gambar, upload aset, memuat toko/menu, order pelanggan, data dapur/admin, dan `refreshRouteData`. |
| `cart-checkout.js` | Menghitung subtotal/diskon/total, mengevaluasi minimum multi-voucher secara berurutan pada subtotal tersisa, menerapkan voucher otomatis/manual, checkout order, menyimpan order tamu, reorder, dan mengunduh QRIS. |
| `customer-auth-profile.js` | Login/register, PIN dan remember-me, profil, stamp loyalty, carousel promo, dan pengaturan suara notifikasi pelanggan. |
| `customer-menu.js` | Helper inline/date grouping/status push, banner notifikasi, kategori, dan render beranda katalog menu. |
| `customer-history.js` | Riwayat order pelanggan dan tampilan seluruh riwayat order untuk staf/admin. |
| `customer-checkout-modals.js` | Modal konfirmasi checkout dan popup pembayaran QRIS. |
| `staff-kitchen.js` | Perubahan status order, Wake Lock dan notifikasi perangkat, login gate staf/admin, serta layar dapur. |
| `admin-catalog.js` | Upload foto, CRUD dan pengurutan menu, serta CRUD dan render voucher. |
| `admin-store-settings.js` | Draft aset, branding toko, Open Graph, banner promo, QRIS, stiker stamp, audio notifikasi, dan pengaturan toko/sistem. |
| `admin-dashboard.js` | Shell dashboard admin, animasi keuangan, tab order, pelanggan, dan karyawan. |
| `main.js` | Langganan push pelanggan, polling perubahan status order pelanggan, feedback suara/getar/notifikasi, event handler global untuk inline HTML, render utama/tab/navbar, inisialisasi Service Worker, dan refresh berkala. |

### Catatan kecocokan frontend/backend

- Evaluasi multi-voucher di frontend dan backend memeriksa `min_order` terhadap
  subtotal berjalan setelah voucher sebelumnya. Backend juga mencocokkan
  `owner_user_id` dengan identitas sesi saat validasi maupun pembuatan order.
- Halaman internal kanonis dirender oleh shell SPA dan route JavaScript. Hindari
  menganggap salinan HTML di `web/admin/` dan `web/dapur/` sebagai source UI
  terpisah tanpa terlebih dahulu menyelaraskan asetnya.

## 4. Panduan Cepat Lokasi Edit (Cheat Sheet Pengeditan)

| Kebutuhan Perubahan | File Target yang Diedit | Bagian / Fungsi Terkait |
| --- | --- | --- |
| Ubah skema atau seed SQLite | `backend/src/db.rs` | `init_database`, `CREATE TABLE`, migrasi `ALTER TABLE`, dan seed awal |
| Ubah record/DTO request-response | `backend/src/models.rs` | Struct record database, DTO, `AppState`, `OrderBroadcaster` |
| Tambah endpoint publik | `backend/src/main.rs`, `backend/src/handlers_public.rs` | Registrasi `.route(...)` lalu handler terkait |
| Tambah endpoint admin | `backend/src/main.rs`, `backend/src/handlers_admin.rs` | Registrasi route dan handler CRUD/keuangan |
| Ubah session atau aturan akses role | `backend/src/auth.rs`, `backend/src/db.rs`, `backend/src/handlers_public.rs`, `web/js/api.js`, `web/js/customer-auth-profile.js` | `create_session`, middleware role, alur login/logout, dan pengiriman Bearer token |
| Ubah JSON/API yang dikirim frontend | Handler terkait di `backend/src/`, DTO di `models.rs`, pemanggil di `web/js/api.js` atau UI terkait | Pastikan request/response frontend dan backend tetap sejalan |
| Ubah aturan diskon atau validasi voucher | `backend/src/utils.rs`, `backend/src/handlers_public.rs`, `web/js/cart-checkout.js` | `evaluate_voucher_discount`, `validate_voucher`, `evaluateAutoVoucherForCart`, `applyVoucherCode` |
| Ubah perhitungan/pengiriman order | `backend/src/handlers_public.rs`, `backend/src/models.rs`, `web/js/cart-checkout.js` | `create_order`, `update_order_status`, `handleCheckoutSubmit` |
| Ubah navbar/header | `web/css/layout-nav.css`, `web/index.html`, `web/js/main.js` | `.glass-nav*`, `#bottom-nav-mount`, `syncPersistentBottomNav` |
| Ubah tampilan menu/keranjang | `web/css/menu-cart.css`, `web/js/customer-menu.js`, `web/js/cart-checkout.js`, `web/js/customer-checkout-modals.js` | `renderCustomerHome`, `updateCartQty`, `renderCheckoutModal` |
| Ubah riwayat, tracker, atau stamp | `web/css/history-profile.css`, `web/js/customer-history.js`, `web/js/customer-auth-profile.js`, handler status di backend | `renderCustomerHistory`, `renderCustomerProfile`, `update_order_status` |
| Ubah tampilan/action dapur atau admin | `web/css/staff-admin.css`, modul terkait di `web/js/staff-kitchen.js` atau `web/js/admin-*.js`, `backend/src/handlers_admin.rs` | `renderKitchenView`, tab admin, handler aksi |
| Ubah suara, izin, atau langganan push | `web/js/state.js`, `web/js/main.js`, `backend/src/push.rs`, `web/sw.js` | `playOrderSound`, fungsi subscribe, handler push, event Service Worker |
| Ubah ikon atau metadata instalasi PWA | `web/icon.svg`, `web/manifest.webmanifest`, `web/index.html` | Ikon notifikasi, manifest, favicon |
| Ubah penyajian aset/upload | `backend/src/main.rs`, `backend/src/handlers_admin.rs`, `web/js/api.js` | `ServeDir`, `upload_asset`, `uploadFileToServer` |

## 5. Cara Menjalankan, Build, & Aturan Cache PWA

### Build dan menjalankan backend

Jalankan perintah dari folder `backend/` agar database relatif dan path `../web`
sesuai:

```powershell
cd backend
cargo check
cargo test
cargo build --release
cargo run
```

Server mendengarkan pada `0.0.0.0:3000`; buka `http://localhost:3000` untuk
frontend. Tidak ada tahap build frontend/npm pada struktur saat ini.

`start-hanin.bat` di root menjalankan executable release di
`backend\target\release\hanin-cooking-backend.exe`, lalu menjalankan Cloudflare
Tunnel bernama `hanin-cooking`. Buat release build terlebih dahulu dan pastikan
`cloudflared` beserta konfigurasinya tersedia. Script tersebut menetapkan path
VAPID dan subject sendiri; tinjau nilainya sebelum digunakan pada lingkungan
lain.

### Konfigurasi Web Push VAPID

Backend membaca dua environment variable berikut saat startup:

- `VAPID_PRIVATE_KEY_PATH`: path ke file kunci privat PEM.
- `VAPID_SUBJECT`: URI kontak VAPID dengan skema `mailto:` atau `https:`.

Jika path kunci tidak diatur, Web Push dinonaktifkan dan backend tetap dapat
berjalan. Jika path diatur, `VAPID_SUBJECT` wajib valid. Contoh PowerShell untuk
pengembangan lokal (simpan kunci di `backend/`, jangan commit atau bagikan):

```powershell
cd backend
openssl ecparam -name prime256v1 -genkey -noout -out vapid_private.pem
$env:VAPID_PRIVATE_KEY_PATH = (Resolve-Path .\vapid_private.pem).Path
$env:VAPID_SUBJECT = "mailto:alamat-email-aktif@domain-anda"
cargo run
```

`backend/.gitignore` mengabaikan file database, target build, dan
`vapid_private.pem`. Gunakan kunci yang sama secara konsisten agar langganan push
perangkat yang tersimpan tetap cocok.

### Aturan cache PWA

Setiap kali mengubah CSS atau JavaScript:

1. Naikkan query versi aset terkait di `web/index.html` (misalnya `?v=1` menjadi
   `?v=2`).
2. Samakan path dan query versi tersebut di `STATIC_ASSETS` pada `web/sw.js`.
3. Naikkan `CACHE_NAME` pada `web/sw.js` agar Service Worker menginstal cache
   baru dan membersihkan cache versi sebelumnya.

Pastikan versi yang didaftarkan sama persis dengan URL yang dimuat halaman.

## Catatan Pembaruan Terbaru (6 Desember 2026)

Bagian ini mencatat perubahan terbaru tanpa mengganti peta arsitektur dan panduan
yang sudah dijelaskan di atas.

### Autentikasi dan otorisasi server

- `backend/src/auth.rs` mengelola sesi Bearer acak dengan masa berlaku 30 hari,
  validasi sesi, middleware role, dan pencabutan sesi saat logout. Login dan
  pendaftaran mengembalikan token bersama data akun.
- Sesi disimpan pada tabel SQLite `user_sessions`, yang dibuat oleh
  `backend/src/db.rs`. Frontend di `web/js/api.js` mengirim token lewat header
  `Authorization: Bearer ...`; logout tersedia pada halaman pelanggan, dapur,
  dan admin. Token berada di `localStorage`, jadi perlindungan terhadap XSS tetap
  penting.
- Semua endpoint `/api/admin/*` memerlukan role `admin`. Perubahan status order
  memerlukan role `staff` atau `admin`. Profil pengguna dan klaim stamp juga
  memerlukan sesi yang sesuai.
- Daftar order penuh dibatasi untuk staf/admin. Endpoint event real-time
  memfilter data di backend: staf/admin menerima semua event, pelanggan yang
  masuk menerima event miliknya, dan tamu hanya menerima event untuk ID order
  yang dikirim melalui `order_ids`.

### Pembaruan validasi voucher

- `web/js/cart-checkout.js` dan `backend/src/utils.rs` mengevaluasi
  `min_order` voucher secara berurutan berdasarkan subtotal tersisa setelah
  voucher sebelumnya diterapkan.
- `backend/src/handlers_public.rs` memakai identitas sesi untuk memeriksa
  `owner_user_id` saat validasi voucher dan pembuatan order. Voucher umum tetap
  dapat dipakai tanpa login; voucher milik akun hanya berlaku untuk pemiliknya.
- `backend/src/handlers_admin.rs::update_voucher` mengembalikan `404` bila
  `rows_affected()` bernilai nol dan menolak kode voucher kosong.

### Cache aset dan verifikasi

Versi JavaScript shell utama, `/admin`, `/dapur`, dan `STATIC_ASSETS` Service
Worker diselaraskan. Efek glossy badge stamp memakai `customer-menu.js?v=3` dan
`menu-cart.css?v=6`; `CACHE_NAME` Service Worker adalah
`hanin-cooking-shell-v48`.

Perubahan backend telah diverifikasi dengan `cargo check` dan `cargo test`
(6 tes lulus). Sintaks JavaScript, perhitungan minimum multi-voucher di frontend,
serta keselarasan versi aset shell dan Service Worker juga telah diperiksa.