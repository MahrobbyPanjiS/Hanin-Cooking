@echo off
title Server Hanin Cooking

REM Menjalankan backend Rust beserta konfigurasi Web Push VAPID
start "Hanin Cooking Backend" cmd /k "cd /d %~dp0backend && set VAPID_PRIVATE_KEY_PATH=vapid_private.pem && set VAPID_SUBJECT=mailto:admin@hanin.edelweisscraft.online && .\target\release\hanin-cooking-backend.exe"

REM Memberi jeda 3 detik agar server lokal siap menerima koneksi
timeout /t 3 /nobreak > nul

REM Menjalankan Cloudflare Tunnel untuk akses publik HTTPS
start "Hanin Cooking Tunnel" cmd /k "cloudflared tunnel run --url http://127.0.0.1:3000 hanin-cooking"