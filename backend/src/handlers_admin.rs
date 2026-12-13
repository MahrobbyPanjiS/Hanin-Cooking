use crate::{handlers_public::get_store_status, models::*, utils::*};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use sqlx::SqlitePool;
use std::{fs, path::Path as FsPath};

fn normalize_variants_json(raw: Option<String>) -> String {
    let trimmed = raw.unwrap_or_default().trim().to_string();
    if trimmed.is_empty() {
        return "[]".to_string();
    }
    match serde_json::from_str::<Vec<MenuVariantGroup>>(&trimmed) {
        Ok(groups) => {
            let cleaned: Vec<MenuVariantGroup> = groups
                .into_iter()
                .filter_map(|g| {
                    let group_name = g.name.trim().to_string();
                    if group_name.is_empty() {
                        return None;
                    }
                    let opts: Vec<MenuVariantOption> = g
                        .options
                        .into_iter()
                        .filter_map(|o| {
                            let label = o.label.trim().to_string();
                            if label.is_empty() {
                                return None;
                            }
                            Some(MenuVariantOption {
                                label,
                                price_delta: o.price_delta.max(0),
                            })
                        })
                        .collect();
                    if opts.is_empty() {
                        return None;
                    }
                    Some(MenuVariantGroup {
                        name: group_name,
                        required: g.required,
                        options: opts,
                    })
                })
                .collect();
            serde_json::to_string(&cleaned).unwrap_or_else(|_| "[]".to_string())
        }
        Err(_) => "[]".to_string(),
    }
}

fn collect_store_asset_urls(settings: &StoreSettings) -> Vec<String> {
    let mut urls = vec![
        settings.header_logo_url.clone(),
        settings.header_banner_url.clone(),
        settings.notif_icon_url.clone(),
        settings.app_icon_url.clone(),
        settings.og_image_url.clone(),
        settings.qris_image_url.clone(),
        settings.stamp_sticker_url.clone(),
        settings.notif_sound.clone(),
        settings.customer_notif_sound.clone(),
    ];

    for banner in &settings.promo_banners {
        if !banner.image_url.trim().is_empty() {
            urls.push(banner.image_url.clone());
        }
    }

    urls
}

pub(crate) async fn update_store_status(
    State(pool): State<SqlitePool>,
    Json(payload): Json<UpdateStoreRequest>,
) -> impl IntoResponse {
    let old_settings = load_store_settings_from_db(&pool).await;
    let old_urls = collect_store_asset_urls(&old_settings);

    let mut pairs: Vec<(&str, String)> = vec![
        (
            "is_open",
            if payload.is_open {
                "true".to_string()
            } else {
                "false".to_string()
            },
        ),
        ("announcement", payload.announcement.trim().to_string()),
    ];

    if let Some(name) = payload.store_name {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            pairs.push(("store_name", trimmed.to_string()));
        }
    }
    if let Some(subtitle) = payload.store_subtitle {
        pairs.push(("store_subtitle", subtitle.trim().to_string()));
    }
    if let Some(logo) = payload.header_logo_url {
        pairs.push(("header_logo_url", logo.trim().to_string()));
    }
    if let Some(banner) = payload.header_banner_url {
        pairs.push(("header_banner_url", banner.trim().to_string()));
    }
    if let Some(notif_icon) = payload.notif_icon_url {
        pairs.push(("notif_icon_url", notif_icon.trim().to_string()));
    }
    if let Some(app_icon) = payload.app_icon_url {
        pairs.push(("app_icon_url", app_icon.trim().to_string()));
    }
    if let Some(site_url) = payload.site_url {
        pairs.push((
            "site_url",
            site_url.trim().trim_end_matches('/').to_string(),
        ));
    }
    if let Some(og_title) = payload.og_title {
        pairs.push(("og_title", og_title.trim().to_string()));
    }
    if let Some(og_desc) = payload.og_description {
        pairs.push(("og_description", og_desc.trim().to_string()));
    }
    if let Some(og_img) = payload.og_image_url {
        pairs.push(("og_image_url", og_img.trim().to_string()));
    }
    if let Some(qris) = payload.qris_image_url {
        pairs.push(("qris_image_url", qris.trim().to_string()));
    }
    if let Some(sound) = payload.notif_sound {
        pairs.push(("notif_sound", sound.trim().to_string()));
    }
    if let Some(cust_sound) = payload.customer_notif_sound {
        pairs.push(("customer_notif_sound", cust_sound.trim().to_string()));
    }
    if let Some(req) = payload.notif_required {
        pairs.push((
            "notif_required",
            if req {
                "true".to_string()
            } else {
                "false".to_string()
            },
        ));
    }
    if let Some(st_en) = payload.stamp_enabled {
        pairs.push((
            "stamp_enabled",
            if st_en {
                "true".to_string()
            } else {
                "false".to_string()
            },
        ));
    }
    if let Some(st_mode) = payload.stamp_mode {
        pairs.push(("stamp_mode", st_mode.trim().to_string()));
    }
    if let Some(st_val) = payload.stamp_value {
        pairs.push(("stamp_value", st_val.max(1).to_string()));
    }
    if let Some(st_target) = payload.stamp_target {
        pairs.push(("stamp_target", st_target.max(1).to_string()));
    }
    if let Some(st_reward) = payload.stamp_reward_text {
        pairs.push(("stamp_reward_text", st_reward.trim().to_string()));
    }
    if let Some(st_reward_val) = payload.stamp_reward_value {
        pairs.push(("stamp_reward_value", st_reward_val.max(0).to_string()));
    }
    if let Some(sticker_url) = payload.stamp_sticker_url {
        pairs.push(("stamp_sticker_url", sticker_url.trim().to_string()));
    }
    if let Some(banners) = payload.promo_banners {
        if let Ok(serialized) = serde_json::to_string(&banners) {
            pairs.push(("promo_banners", serialized));
        }
    }
    if let Some(interval_ms) = payload.promo_slide_interval_ms {
        let normalized = if interval_ms <= 0 {
            0
        } else {
            interval_ms.clamp(1000, 60000)
        };
        pairs.push(("promo_slide_interval_ms", normalized.to_string()));
    }

    for (k, v) in pairs {
        let _ = sqlx::query("INSERT OR REPLACE INTO store_settings (key, value) VALUES (?, ?)")
            .bind(k)
            .bind(v)
            .execute(&pool)
            .await;
    }

    // Bersihkan file unggahan lama yang sudah tidak lagi direferensikan di pengaturan maupun menu
    for old_url in old_urls {
        if !old_url.trim().is_empty() {
            delete_uploaded_asset_if_unused(&pool, &old_url).await;
        }
    }

    get_store_status(State(pool)).await.into_response()
}

/// Endpoint upload gambar makanan, logo, banner, QRIS, stiker stamp, atau audio notifikasi ke folder ../web/uploads
pub(crate) async fn upload_asset(Json(payload): Json<UploadAssetRequest>) -> impl IntoResponse {
    let bytes = match decode_base64_payload(&payload.data_base64) {
        Ok(b) if !b.is_empty() => b,
        Ok(_) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": "File kosong" })),
            )
                .into_response();
        }
        Err(err) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": err })),
            )
                .into_response();
        }
    };

    let ext = FsPath::new(&payload.filename)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("bin")
        .to_lowercase();

    let safe_ext: String = ext
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect();

    let final_ext = if safe_ext.is_empty() {
        "bin".to_string()
    } else {
        safe_ext
    };

    let _ = fs::create_dir_all("../web/uploads");
    let unique_name = format!("{}.{}", uuid::Uuid::new_v4(), final_ext);
    let save_path = format!("../web/uploads/{}", unique_name);

    match fs::write(&save_path, bytes) {
        Ok(_) => (
            StatusCode::CREATED,
            Json(serde_json::json!({
                "url": format!("/uploads/{}", unique_name),
                "filename": unique_name
            })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("Gagal menyimpan file: {}", err) })),
        )
            .into_response(),
    }
}

/// Endpoint menghapus file draft/sementara di ../web/uploads yang belum tersimpan atau batal digunakan
pub(crate) async fn delete_uploaded_asset(
    State(pool): State<SqlitePool>,
    Json(payload): Json<DeleteAssetRequest>,
) -> impl IntoResponse {
    let Some(file_name) = extract_local_upload_filename(&payload.url) else {
        return (
            StatusCode::OK,
            Json(serde_json::json!({
                "deleted": false,
                "message": "URL bukan file unggahan lokal"
            })),
        )
            .into_response();
    };

    delete_uploaded_asset_if_unused(&pool, &payload.url).await;

    let path = format!("../web/uploads/{}", file_name);
    let still_exists = FsPath::new(&path).exists();

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "deleted": !still_exists,
            "filename": file_name
        })),
    )
        .into_response()
}

pub(crate) async fn create_menu(
    State(pool): State<SqlitePool>,
    Json(payload): Json<UpsertMenuRequest>,
) -> impl IntoResponse {
    let earns_stamp = payload.earns_stamp.unwrap_or(true);
    let variants_json = normalize_variants_json(payload.variants_json);
    // Menu baru otomatis masuk di urutan paling akhir
    let next_sort_order: i64 = sqlx::query_scalar("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM menus")
        .fetch_one(&pool)
        .await
        .unwrap_or(1);
    let res = sqlx::query(
        "INSERT INTO menus (name, category, description, price, cost_price, image_url, is_available, daily_quota, earns_stamp, sort_order, variants_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(payload.name.trim())
    .bind(payload.category.trim())
    .bind(payload.description.trim())
    .bind(payload.price)
    .bind(payload.cost_price)
    .bind(payload.image_url.unwrap_or_default().trim())
    .bind(payload.is_available)
    .bind(payload.daily_quota)
    .bind(earns_stamp)
    .bind(next_sort_order)
    .bind(&variants_json)
    .execute(&pool)
    .await;

    match res {
        Ok(r) => (
            StatusCode::CREATED,
            Json(serde_json::json!({ "id": r.last_insert_rowid(), "message": "Menu berhasil ditambahkan" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn update_menu(
    State(pool): State<SqlitePool>,
    Path(menu_id): Path<i64>,
    Json(payload): Json<UpsertMenuRequest>,
) -> impl IntoResponse {
    let old_image_row: Option<(String,)> =
        sqlx::query_as("SELECT image_url FROM menus WHERE id = ?")
            .bind(menu_id)
            .fetch_optional(&pool)
            .await
            .unwrap_or(None);
    let old_image_url = old_image_row.map(|r| r.0).unwrap_or_default();
    let new_image_url = payload.image_url.unwrap_or_default().trim().to_string();
    let variants_json = normalize_variants_json(payload.variants_json);

    let res = sqlx::query(
        "UPDATE menus SET name = ?, category = ?, description = ?, price = ?, cost_price = ?, image_url = ?, is_available = ?, daily_quota = ?, earns_stamp = COALESCE(?, earns_stamp), variants_json = ? WHERE id = ?",
    )
    .bind(payload.name.trim())
    .bind(payload.category.trim())
    .bind(payload.description.trim())
    .bind(payload.price)
    .bind(payload.cost_price)
    .bind(&new_image_url)
    .bind(payload.is_available)
    .bind(payload.daily_quota)
    .bind(payload.earns_stamp)
    .bind(&variants_json)
    .bind(menu_id)
    .execute(&pool)
    .await;

    match res {
        Ok(_) => {
            if !old_image_url.trim().is_empty() && old_image_url.trim() != new_image_url {
                delete_uploaded_asset_if_unused(&pool, &old_image_url).await;
            }
            (
                StatusCode::OK,
                Json(serde_json::json!({ "message": "Menu berhasil diperbarui" })),
            )
                .into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

/// Menyimpan urutan tampil menu sesuai daftar id dari admin (urutan array = urutan tampil)
pub(crate) async fn reorder_menus(
    State(pool): State<SqlitePool>,
    Json(payload): Json<ReorderMenusRequest>,
) -> impl IntoResponse {
    let mut tx = match pool.begin().await {
        Ok(tx) => tx,
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": err.to_string() })),
            )
                .into_response();
        }
    };

    for (index, menu_id) in payload.ids.iter().enumerate() {
        if let Err(err) = sqlx::query("UPDATE menus SET sort_order = ? WHERE id = ?")
            .bind((index as i64) + 1)
            .bind(menu_id)
            .execute(&mut *tx)
            .await
        {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": err.to_string() })),
            )
                .into_response();
        }
    }

    match tx.commit().await {
        Ok(_) => (
            StatusCode::OK,
            Json(serde_json::json!({ "message": "Urutan menu berhasil disimpan" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn delete_menu(
    State(pool): State<SqlitePool>,
    Path(menu_id): Path<i64>,
) -> impl IntoResponse {
    let old_image_row: Option<(String,)> =
        sqlx::query_as("SELECT image_url FROM menus WHERE id = ?")
            .bind(menu_id)
            .fetch_optional(&pool)
            .await
            .unwrap_or(None);
    let old_image_url = old_image_row.map(|r| r.0).unwrap_or_default();

    let _ = sqlx::query("DELETE FROM menus WHERE id = ?")
        .bind(menu_id)
        .execute(&pool)
        .await;

    if !old_image_url.trim().is_empty() {
        delete_uploaded_asset_if_unused(&pool, &old_image_url).await;
    }

    (
        StatusCode::OK,
        Json(serde_json::json!({ "message": "Menu berhasil dihapus" })),
    )
        .into_response()
}

/* ==================== KELOLA VOUCHER DISKON (ADMIN) ==================== */

pub(crate) async fn list_vouchers(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let vouchers = sqlx::query_as::<_, VoucherRecord>(
        "SELECT id, code, description, discount_type, discount_value, min_order, daily_limit, auto_apply, multiply_by_qty, owner_user_id, is_active, created_at FROM vouchers ORDER BY id DESC",
    )
    .fetch_all(&pool)
    .await
    .unwrap_or_default();

    let mut output: Vec<VoucherWithUsage> = Vec::with_capacity(vouchers.len());

    for v in vouchers {
        let used_today = voucher_used_today(&pool, &v.code).await;
        let remaining_today = (v.daily_limit - used_today).max(0);
        output.push(VoucherWithUsage {
            voucher: v,
            used_today,
            remaining_today,
        });
    }

    (StatusCode::OK, Json(output)).into_response()
}

pub(crate) async fn create_voucher(
    State(pool): State<SqlitePool>,
    Json(payload): Json<UpsertVoucherRequest>,
) -> impl IntoResponse {
    let code = payload.code.trim().to_uppercase();
    if code.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Kode voucher wajib diisi" })),
        )
            .into_response();
    }

    let created_at = now_wib_rfc3339();
    let auto_apply = payload.auto_apply.unwrap_or(false);
    let multiply_by_qty = payload.multiply_by_qty.unwrap_or(false);
    let res = sqlx::query(
        "INSERT INTO vouchers (code, description, discount_type, discount_value, min_order, daily_limit, auto_apply, multiply_by_qty, owner_user_id, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)",
    )
    .bind(&code)
    .bind(payload.description.unwrap_or_default().trim())
    .bind(payload.discount_type.trim())
    .bind(payload.discount_value.max(0))
    .bind(payload.min_order.max(0))
    .bind(payload.daily_limit.max(1))
    .bind(auto_apply)
    .bind(multiply_by_qty)
    .bind(payload.is_active)
    .bind(&created_at)
    .execute(&pool)
    .await;

    match res {
        Ok(r) => (
            StatusCode::CREATED,
            Json(serde_json::json!({ "id": r.last_insert_rowid(), "message": "Voucher berhasil dibuat" })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::CONFLICT,
            Json(serde_json::json!({ "error": "Kode voucher sudah digunakan" })),
        )
            .into_response(),
    }
}

pub(crate) async fn update_voucher(
    State(pool): State<SqlitePool>,
    Path(voucher_id): Path<i64>,
    Json(payload): Json<UpsertVoucherRequest>,
) -> impl IntoResponse {
    let code = payload.code.trim().to_uppercase();
    if code.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Kode voucher wajib diisi" })),
        )
            .into_response();
    }
    let auto_apply = payload.auto_apply.unwrap_or(false);
    let multiply_by_qty = payload.multiply_by_qty.unwrap_or(false);
    let res = sqlx::query(
        "UPDATE vouchers SET code = ?, description = ?, discount_type = ?, discount_value = ?, min_order = ?, daily_limit = ?, auto_apply = ?, multiply_by_qty = ?, is_active = ? WHERE id = ?",
    )
    .bind(&code)
    .bind(payload.description.unwrap_or_default().trim())
    .bind(payload.discount_type.trim())
    .bind(payload.discount_value.max(0))
    .bind(payload.min_order.max(0))
    .bind(payload.daily_limit.max(1))
    .bind(auto_apply)
    .bind(multiply_by_qty)
    .bind(payload.is_active)
    .bind(voucher_id)
    .execute(&pool)
    .await;

    match res {
        Ok(result) if result.rows_affected() == 0 => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Voucher tidak ditemukan" })),
        )
            .into_response(),
        Ok(_) => (
            StatusCode::OK,
            Json(serde_json::json!({ "message": "Voucher diperbarui" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn delete_voucher(
    State(pool): State<SqlitePool>,
    Path(voucher_id): Path<i64>,
) -> impl IntoResponse {
    let _ = sqlx::query("DELETE FROM vouchers WHERE id = ?")
        .bind(voucher_id)
        .execute(&pool)
        .await;

    (
        StatusCode::OK,
        Json(serde_json::json!({ "message": "Voucher dihapus" })),
    )
        .into_response()
}

/* ==================== HAPUS DATA ORDERAN (1-PER-1 / SEMUA) ==================== */

pub(crate) async fn delete_single_order(
    State(pool): State<SqlitePool>,
    Path(order_id): Path<String>,
) -> impl IntoResponse {
    crate::payments::remove_proof_files_for_order(&pool, &order_id).await;
    let _ = sqlx::query("DELETE FROM voucher_usage WHERE order_id = ?")
        .bind(&order_id)
        .execute(&pool)
        .await;
    let _ = sqlx::query("DELETE FROM order_items WHERE order_id = ?")
        .bind(&order_id)
        .execute(&pool)
        .await;
    let _ = sqlx::query("DELETE FROM orders WHERE id = ?")
        .bind(&order_id)
        .execute(&pool)
        .await;

    (
        StatusCode::OK,
        Json(serde_json::json!({ "message": "Data orderan berhasil dihapus" })),
    )
        .into_response()
}

pub(crate) async fn delete_all_orders(State(pool): State<SqlitePool>) -> impl IntoResponse {
    crate::payments::remove_all_proof_files();
    let _ = sqlx::query("DELETE FROM voucher_usage").execute(&pool).await;
    let _ = sqlx::query("DELETE FROM order_items").execute(&pool).await;
    let _ = sqlx::query("DELETE FROM orders").execute(&pool).await;

    (
        StatusCode::OK,
        Json(serde_json::json!({ "message": "Seluruh data orderan berhasil dikosongkan" })),
    )
        .into_response()
}

/* ==================== KONTROL DATABASE PELANGGAN (ADMIN) ==================== */

pub(crate) async fn list_customers_for_admin(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let customers = sqlx::query_as::<_, UserAccount>(
        "SELECT id, name, phone, role, default_address, stamps, created_at FROM users WHERE role = 'customer' ORDER BY created_at DESC",
    )
    .fetch_all(&pool)
    .await
    .unwrap_or_default();

    let order_sql = format!(
        "SELECT {} FROM orders WHERE user_id = ? ORDER BY created_at DESC",
        ORDER_SELECT_COLS
    );

    let mut result: Vec<CustomerDetailForAdmin> = Vec::with_capacity(customers.len());

    for cust in customers {
        let user_orders = sqlx::query_as::<_, OrderRecord>(&order_sql)
            .bind(&cust.id)
            .fetch_all(&pool)
            .await
            .unwrap_or_default();

        let total_orders = user_orders.len() as i64;
        let completed_orders = user_orders
            .iter()
            .filter(|o| o.order_status == "completed")
            .count() as i64;
        let total_spent: i64 = user_orders
            .iter()
            .filter(|o| o.order_status == "completed")
            .map(|o| o.total_amount)
            .sum();

        let orders_with_items = attach_items_to_orders(&pool, user_orders).await;

        result.push(CustomerDetailForAdmin {
            user: cust,
            total_orders,
            completed_orders,
            total_spent,
            orders: orders_with_items,
        });
    }

    (StatusCode::OK, Json(result)).into_response()
}

pub(crate) async fn admin_update_customer(
    State(pool): State<SqlitePool>,
    Path(customer_id): Path<String>,
    Json(payload): Json<AdminUpdateCustomerRequest>,
) -> impl IntoResponse {
    let name = payload.name.trim();
    let phone = payload.phone.trim();
    let address = payload.default_address.trim();
    let stamps = payload.stamps.max(0);

    if name.is_empty() || phone.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Nama dan nomor HP pelanggan wajib diisi" })),
        )
            .into_response();
    }

    let res = if let Some(new_pin) = payload.pin {
        let p = new_pin.trim();
        if !p.is_empty() {
            sqlx::query(
                "UPDATE users SET name = ?, phone = ?, default_address = ?, stamps = ?, pin = ? WHERE id = ? AND role = 'customer'",
            )
            .bind(name)
            .bind(phone)
            .bind(address)
            .bind(stamps)
            .bind(p)
            .bind(&customer_id)
            .execute(&pool)
            .await
        } else {
            sqlx::query(
                "UPDATE users SET name = ?, phone = ?, default_address = ?, stamps = ? WHERE id = ? AND role = 'customer'",
            )
            .bind(name)
            .bind(phone)
            .bind(address)
            .bind(stamps)
            .bind(&customer_id)
            .execute(&pool)
            .await
        }
    } else {
        sqlx::query(
            "UPDATE users SET name = ?, phone = ?, default_address = ?, stamps = ? WHERE id = ? AND role = 'customer'",
        )
        .bind(name)
        .bind(phone)
        .bind(address)
        .bind(stamps)
        .bind(&customer_id)
        .execute(&pool)
        .await
    };

    match res {
        Ok(_) => (
            StatusCode::OK,
            Json(serde_json::json!({ "message": "Data pelanggan berhasil diperbarui" })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::CONFLICT,
            Json(serde_json::json!({ "error": "Nomor HP sudah terdaftar pada akun lain" })),
        )
            .into_response(),
    }
}

pub(crate) async fn admin_delete_customer(
    State(pool): State<SqlitePool>,
    Path(customer_id): Path<String>,
) -> impl IntoResponse {
    let _ = sqlx::query("DELETE FROM users WHERE id = ? AND role = 'customer'")
        .bind(&customer_id)
        .execute(&pool)
        .await;

    (
        StatusCode::OK,
        Json(serde_json::json!({ "message": "Akun pelanggan berhasil dihapus" })),
    )
        .into_response()
}

/* ==================== KELOLA KARYAWAN & KEUANGAN ==================== */

pub(crate) async fn list_staff(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let staff = sqlx::query_as::<_, UserAccount>(
        "SELECT id, name, phone, role, default_address, stamps, created_at FROM users WHERE role IN ('staff', 'admin') ORDER BY created_at ASC",
    )
    .fetch_all(&pool)
    .await
    .unwrap_or_default();

    (StatusCode::OK, Json(staff)).into_response()
}

pub(crate) async fn create_staff(
    State(pool): State<SqlitePool>,
    Json(payload): Json<CreateStaffRequest>,
) -> impl IntoResponse {
    let id = uuid::Uuid::new_v4().to_string();
    let created_at = now_wib_rfc3339();

    let res = sqlx::query(
        "INSERT INTO users (id, name, phone, pin, role, default_address, stamps, created_at) VALUES (?, ?, ?, ?, 'staff', '', 0, ?)",
    )
    .bind(&id)
    .bind(payload.name.trim())
    .bind(payload.phone.trim())
    .bind(payload.pin.trim())
    .bind(&created_at)
    .execute(&pool)
    .await;

    match res {
        Ok(_) => (
            StatusCode::CREATED,
            Json(serde_json::json!({ "id": id, "message": "Akun karyawan berhasil dibuat" })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::CONFLICT,
            Json(serde_json::json!({ "error": "Nomor telepon sudah digunakan akun lain" })),
        )
            .into_response(),
    }
}

pub(crate) async fn delete_staff(
    State(pool): State<SqlitePool>,
    Path(staff_id): Path<String>,
) -> impl IntoResponse {
    let _ = sqlx::query("DELETE FROM users WHERE id = ? AND role = 'staff'")
        .bind(staff_id)
        .execute(&pool)
        .await;

    (
        StatusCode::OK,
        Json(serde_json::json!({ "message": "Akun karyawan dihapus" })),
    )
        .into_response()
}

pub(crate) async fn get_finance_summary(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let total_orders: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM orders WHERE order_status != 'cancelled'")
            .fetch_one(&pool)
            .await
            .unwrap_or((0,));

    let completed_stats: (i64, Option<i64>, Option<i64>) = sqlx::query_as(
        "SELECT COUNT(*), SUM(total_amount), SUM(total_cost) FROM orders WHERE order_status = 'completed'",
    )
    .fetch_one(&pool)
    .await
    .unwrap_or((0, Some(0), Some(0)));

    let gross_revenue = completed_stats.1.unwrap_or(0);
    let total_cost = completed_stats.2.unwrap_or(0);
    let net_profit = gross_revenue - total_cost;

    Json(FinanceSummary {
        total_orders: total_orders.0,
        completed_orders: completed_stats.0,
        gross_revenue,
        total_cost,
        net_profit,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    #[tokio::test]
    async fn updating_unknown_voucher_returns_not_found() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("Database tes SQLite harus dapat dibuat");
        sqlx::query(
            "CREATE TABLE vouchers (id INTEGER PRIMARY KEY, code TEXT NOT NULL, description TEXT NOT NULL, discount_type TEXT NOT NULL, discount_value INTEGER NOT NULL, min_order INTEGER NOT NULL, daily_limit INTEGER NOT NULL, auto_apply BOOLEAN NOT NULL, multiply_by_qty BOOLEAN NOT NULL DEFAULT 0, is_active BOOLEAN NOT NULL)",
        )
        .execute(&pool)
        .await
        .expect("Tabel voucher tes harus dapat dibuat");

        let response = update_voucher(
            State(pool),
            Path(999),
            Json(UpsertVoucherRequest {
                code: "UPDATED".to_string(),
                description: Some("Voucher tes".to_string()),
                discount_type: "fixed".to_string(),
                discount_value: 1000,
                min_order: 0,
                daily_limit: 10,
                auto_apply: Some(false),
                multiply_by_qty: Some(false),
                is_active: true,
            }),
        )
        .await
        .into_response();

        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }
}