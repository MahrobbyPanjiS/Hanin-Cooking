# Hanin-Cooking

## Backend (Rust)

Backend awal menggunakan Axum dan SQLite. Untuk menjalankannya dari root
repository:

```bash
cd backend
cargo run
```

Server berjalan di `http://localhost:3000`. Endpoint awal:

- `GET /api/health` untuk status server.
- `GET /api/menus` untuk daftar menu.

Database `backend/hanin_cooking.db` dan data menu contoh dibuat otomatis saat
backend pertama kali dijalankan. Akun admin demo memakai telepon
`089669459011` dan PIN `123456`; kredensial ini hanya untuk pengembangan lokal,
karena autentikasi dan pengelolaan kredensial belum diimplementasikan.

## Menjalankan aplikasi dan preview web

Axum menyajikan API sekaligus frontend dari folder `web/` pada port 3000. Dari
root repository jalankan:

```bash
cd backend
cargo run
```

Buka port `3000` di Codespaces untuk melihat aplikasi. Preview berisi tab
Beranda, Riwayat, Profil, serta halaman `/dapur/` dan `/admin/`. Pesanan dan
pengaturan preview disimpan di browser yang sama; autentikasi dan alur pesanan
belum terhubung ke backend dan belum untuk pemakaian operasional.