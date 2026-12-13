//! Bukti pembayaran QRIS: unggah, lihat, dan manajemen penyimpanan.
//!
//! Berbeda dengan `web/uploads` (publik), bukti pembayaran disimpan di folder
//! `payment_proofs/` (di samping file database) yang TIDAK disajikan sebagai
//! file statis. Gambar hanya bisa diambil lewat `GET /api/orders/:id/payment-proof`
//! dengan pengecekan akses.

use crate::{
    auth::{auth_error, authenticate_headers, has_authorization_header, AuthenticatedSession},
    models::*,
    utils::*,
};
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use sqlx::{FromRow, SqlitePool};
use std::{collections::HashSet, fs};

pub(crate) const PROOF_DIR: &str = "payment_proofs";
const MAX_PROOF_BYTES: usize = 5 * 1024 * 1024;

/// Mengenali jenis gambar dari isi file (bukan dari nama/ekstensi kiriman pengguna)
fn detect_image_type(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() >= 8 && bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some(("png", "image/png"))
    } else if bytes.len() >= 3 && bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("jpg", "image/jpeg"))
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else {
        None
    }
}

fn mime_from_file_name(file_name: &str) -> &'static str {
    let lower = file_name.to_ascii_lowercase();
    if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else {
        "image/jpeg"
    }
}

/// Nama file bukti hanya boleh huruf/angka/-/. tanpa ".." agar tidak bisa keluar dari folder
fn is_safe_proof_file_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains("..")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')
}

fn proof_path(file_name: &str) -> String {
    format!("{}/{}", PROOF_DIR, file_name)
}

fn remove_proof_file(file_name: &str) -> u64 {
    if !is_safe_proof_file_name(file_name) {
        return 0;
    }
    let path = proof_path(file_name);
    let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    match fs::remove_file(&path) {
        Ok(_) => size,
        Err(_) => 0,
    }
}

/// Dipanggil saat satu pesanan dihapus agar file buktinya ikut terhapus dari server
pub(crate) async fn remove_proof_files_for_order(pool: &SqlitePool, order_id: &str) {
    let row: Option<(String,)> =
        sqlx::query_as("SELECT payment_proof_file FROM orders WHERE id = ?")
            .bind(order_id)
            .fetch_optional(pool)
            .await
            .unwrap_or(None);
    if let Some((file_name,)) = row {
        if !file_name.trim().is_empty() {
            remove_proof_file(file_name.trim());
        }
    }
}

/// Dipanggil saat seluruh pesanan dihapus: kosongkan seluruh folder bukti
pub(crate) fn remove_all_proof_files() -> (u64, u64) {
    let mut count = 0u64;
    let mut bytes = 0u64;
    if let Ok(entries) = fs::read_dir(PROOF_DIR) {
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            if !meta.is_file() {
                continue;
            }
            if fs::remove_file(entry.path()).is_ok() {
                count += 1;
                bytes += meta.len();
            }
        }
    }
    (count, bytes)
}

async fn resolve_session(
    pool: &SqlitePool,
    headers: &HeaderMap,
) -> Result<Option<AuthenticatedSession>, Response> {
    match authenticate_headers(pool, headers).await {
        Ok(session) => {
            if has_authorization_header(headers) && session.is_none() {
                Err(auth_error(
                    StatusCode::UNAUTHORIZED,
                    "Sesi tidak valid atau telah berakhir",
                ))
            } else {
                Ok(session)
            }
        }
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi bukti pembayaran: {err}");
            Err(auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            ))
        }
    }
}

fn is_internal(session: &Option<AuthenticatedSession>) -> bool {
    session
        .as_ref()
        .map(|s| s.role == "staff" || s.role == "admin")
        .unwrap_or(false)
}

/// Staf/admin: semua pesanan. Pelanggan login: hanya pesanan miliknya.
/// Tamu (tanpa login): hanya pesanan tamu (tanpa akun) yang ID-nya ia ketahui.
fn can_access_order(session: &Option<AuthenticatedSession>, order: &OrderRecord) -> bool {
    if is_internal(session) {
        return true;
    }
    match (session.as_ref(), order.user_id.as_deref()) {
        (Some(s), Some(owner)) => s.id == owner,
        (None, None) => true,
        _ => false,
    }
}

async fn fetch_order(pool: &SqlitePool, order_id: &str) -> Option<OrderRecord> {
    let sql = format!("SELECT {} FROM orders WHERE id = ?", ORDER_SELECT_COLS);
    sqlx::query_as::<_, OrderRecord>(&sql)
        .bind(order_id)
        .fetch_optional(pool)
        .await
        .unwrap_or(None)
}

fn json_error(status: StatusCode, message: &str) -> Response {
    (status, Json(serde_json::json!({ "error": message }))).into_response()
}

/// Pelanggan/tamu (atau staf) melampirkan bukti pembayaran QRIS untuk satu pesanan
pub(crate) async fn upload_payment_proof(
    State(app_state): State<AppState>,
    Path(order_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UploadPaymentProofRequest>,
) -> Response {
    let pool = &app_state.pool;
    let session = match resolve_session(pool, &headers).await {
        Ok(s) => s,
        Err(resp) => return resp,
    };

    let Some(order) = fetch_order(pool, &order_id).await else {
        return json_error(StatusCode::NOT_FOUND, "Pesanan tidak ditemukan");
    };
    if !can_access_order(&session, &order) {
        return json_error(
            StatusCode::FORBIDDEN,
            "Bukti hanya dapat dilampirkan oleh pemilik pesanan",
        );
    }
    if !order.payment_method.eq_ignore_ascii_case("qris") {
        return json_error(
            StatusCode::BAD_REQUEST,
            "Bukti pembayaran hanya untuk pesanan dengan metode QRIS",
        );
    }
    if order.order_status == "cancelled" {
        return json_error(StatusCode::BAD_REQUEST, "Pesanan sudah dibatalkan");
    }
    if order.payment_status == "paid" && !is_internal(&session) {
        return json_error(
            StatusCode::BAD_REQUEST,
            "Pembayaran sudah dikonfirmasi, bukti tidak dapat diganti",
        );
    }

    let bytes = match decode_base64_payload(&payload.data_base64) {
        Ok(b) if !b.is_empty() => b,
        Ok(_) => return json_error(StatusCode::BAD_REQUEST, "File bukti kosong"),
        Err(err) => return json_error(StatusCode::BAD_REQUEST, &err),
    };
    if bytes.len() > MAX_PROOF_BYTES {
        return json_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Ukuran bukti pembayaran maksimal 5 MB",
        );
    }
    let Some((ext, _mime)) = detect_image_type(&bytes) else {
        return json_error(
            StatusCode::BAD_REQUEST,
            "Bukti harus berupa gambar (JPG, PNG, atau WEBP)",
        );
    };

    if let Err(err) = fs::create_dir_all(PROOF_DIR) {
        eprintln!("Gagal membuat folder bukti pembayaran: {err}");
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Gagal menyiapkan penyimpanan bukti pembayaran",
        );
    }

    // Satu bukti per pesanan: unggahan baru menggantikan yang lama
    let new_file = format!("{}.{}", order.id, ext);
    if !is_safe_proof_file_name(&new_file) {
        return json_error(StatusCode::BAD_REQUEST, "ID pesanan tidak valid");
    }
    if let Err(err) = fs::write(proof_path(&new_file), &bytes) {
        eprintln!("Gagal menyimpan bukti pembayaran: {err}");
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Gagal menyimpan bukti pembayaran",
        );
    }
    let old_file = order.payment_proof_file.trim().to_string();
    if !old_file.is_empty() && old_file != new_file {
        remove_proof_file(&old_file);
    }

    let uploaded_at = now_wib_rfc3339();
    let update = sqlx::query(
        "UPDATE orders SET payment_proof_file = ?, payment_proof_at = ? WHERE id = ?",
    )
    .bind(&new_file)
    .bind(&uploaded_at)
    .bind(&order.id)
    .execute(pool)
    .await;
    if let Err(err) = update {
        remove_proof_file(&new_file);
        eprintln!("Gagal mencatat bukti pembayaran: {err}");
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Gagal mencatat bukti pembayaran",
        );
    }

    let Some(updated) = fetch_order(pool, &order.id).await else {
        return json_error(StatusCode::NOT_FOUND, "Pesanan tidak ditemukan");
    };
    let Some(with_items) = attach_items_to_orders(pool, vec![updated]).await.pop() else {
        return json_error(StatusCode::NOT_FOUND, "Pesanan tidak ditemukan");
    };
    // Dapur & owner langsung melihat bukti baru lewat stream real-time
    app_state.order_notifier.publish(with_items.clone());

    (StatusCode::CREATED, Json(with_items)).into_response()
}

/// Mengambil gambar bukti pembayaran (staf/admin, pemilik pesanan, atau tamu pemilik ID pesanan)
pub(crate) async fn get_payment_proof(
    State(pool): State<SqlitePool>,
    Path(order_id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let session = match resolve_session(&pool, &headers).await {
        Ok(s) => s,
        Err(resp) => return resp,
    };
    let Some(order) = fetch_order(&pool, &order_id).await else {
        return json_error(StatusCode::NOT_FOUND, "Pesanan tidak ditemukan");
    };
    if !can_access_order(&session, &order) {
        return json_error(StatusCode::FORBIDDEN, "Bukti pembayaran tidak dapat diakses");
    }

    let file_name = order.payment_proof_file.trim().to_string();
    if file_name.is_empty() || !is_safe_proof_file_name(&file_name) {
        return json_error(StatusCode::NOT_FOUND, "Bukti pembayaran belum ada");
    }
    match fs::read(proof_path(&file_name)) {
        Ok(data) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, mime_from_file_name(&file_name)),
                (header::CACHE_CONTROL, "private, no-store"),
                (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            ],
            data,
        )
            .into_response(),
        Err(_) => json_error(
            StatusCode::NOT_FOUND,
            "File bukti pembayaran tidak ditemukan di server",
        ),
    }
}

#[derive(Debug, FromRow)]
struct ProofRow {
    id: String,
    queue_number: i64,
    customer_name: String,
    total_amount: i64,
    payment_status: String,
    order_status: String,
    created_at: String,
    payment_proof_file: String,
    payment_proof_at: String,
    payment_confirmed_by: String,
}

/// Admin: daftar semua bukti yang tersimpan di server beserta ukuran dan kode pesanannya
pub(crate) async fn list_payment_proofs(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let rows = sqlx::query_as::<_, ProofRow>(
        "SELECT id, queue_number, customer_name, total_amount, payment_status, order_status, created_at, payment_proof_file, payment_proof_at, payment_confirmed_by FROM orders WHERE payment_proof_file != '' ORDER BY created_at DESC",
    )
    .fetch_all(&pool)
    .await
    .unwrap_or_default();

    let mut referenced: HashSet<String> = HashSet::new();
    let mut total_bytes: u64 = 0;
    let mut items = Vec::with_capacity(rows.len());

    for row in rows {
        let meta = fs::metadata(proof_path(&row.payment_proof_file)).ok();
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        total_bytes += size;
        referenced.insert(row.payment_proof_file.clone());
        items.push(serde_json::json!({
            "order_id": row.id,
            "short_id": row.id.chars().take(8).collect::<String>().to_uppercase(),
            "queue_number": row.queue_number,
            "customer_name": row.customer_name,
            "total_amount": row.total_amount,
            "payment_status": row.payment_status,
            "order_status": row.order_status,
            "created_at": row.created_at,
            "uploaded_at": row.payment_proof_at,
            "confirmed_by": row.payment_confirmed_by,
            "size_bytes": size,
            "file_exists": meta.is_some(),
        }));
    }

    // File yatim: ada di folder tetapi tidak terhubung ke pesanan mana pun
    let mut orphan_files = 0u64;
    let mut orphan_bytes = 0u64;
    if let Ok(entries) = fs::read_dir(PROOF_DIR) {
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            if !meta.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if !referenced.contains(&name) {
                orphan_files += 1;
                orphan_bytes += meta.len();
            }
        }
    }

    Json(serde_json::json!({
        "total_files": items.len(),
        "total_bytes": total_bytes,
        "orphan_files": orphan_files,
        "orphan_bytes": orphan_bytes,
        "items": items,
    }))
}

/// Admin: hapus satu bukti dari server (file fisik + catatan di database)
pub(crate) async fn delete_payment_proof(
    State(app_state): State<AppState>,
    Path(order_id): Path<String>,
) -> Response {
    let pool = &app_state.pool;
    let Some(order) = fetch_order(pool, &order_id).await else {
        return json_error(StatusCode::NOT_FOUND, "Pesanan tidak ditemukan");
    };

    let file_name = order.payment_proof_file.trim().to_string();
    let freed = if file_name.is_empty() {
        0
    } else {
        remove_proof_file(&file_name)
    };

    let _ = sqlx::query(
        "UPDATE orders SET payment_proof_file = '', payment_proof_at = '' WHERE id = ?",
    )
    .bind(&order_id)
    .execute(pool)
    .await;

    if let Some(updated) = fetch_order(pool, &order_id).await {
        if let Some(with_items) = attach_items_to_orders(pool, vec![updated]).await.pop() {
            app_state.order_notifier.publish(with_items);
        }
    }

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "message": "Bukti pembayaran dihapus dari server",
            "freed_bytes": freed
        })),
    )
        .into_response()
}

/// Admin: hapus seluruh bukti dari server (termasuk file yatim)
pub(crate) async fn delete_all_payment_proofs(State(app_state): State<AppState>) -> Response {
    let pool = &app_state.pool;
    let affected: Vec<(String,)> =
        sqlx::query_as("SELECT id FROM orders WHERE payment_proof_file != ''")
            .fetch_all(pool)
            .await
            .unwrap_or_default();

    let (deleted_files, freed_bytes) = remove_all_proof_files();

    let _ = sqlx::query(
        "UPDATE orders SET payment_proof_file = '', payment_proof_at = '' WHERE payment_proof_file != ''",
    )
    .execute(pool)
    .await;

    // Beritahu layar dapur/owner (dibatasi agar antrean event tidak membludak)
    for (order_id,) in affected.iter().take(50) {
        if let Some(updated) = fetch_order(pool, order_id).await {
            if let Some(with_items) = attach_items_to_orders(pool, vec![updated]).await.pop() {
                app_state.order_notifier.publish(with_items);
            }
        }
    }

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "message": "Semua bukti pembayaran dihapus dari server",
            "deleted_files": deleted_files,
            "cleared_orders": affected.len(),
            "freed_bytes": freed_bytes
        })),
    )
        .into_response()
}