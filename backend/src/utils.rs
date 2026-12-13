use crate::models::*;
use sqlx::SqlitePool;
use std::{fs, path::Path as FsPath};

/// Menghasilkan waktu sekarang dalam zona waktu WIB (UTC+7)
pub(crate) fn now_wib() -> chrono::DateTime<chrono::Utc> {
    chrono::Utc::now() + chrono::Duration::hours(7)
}

pub(crate) fn now_wib_rfc3339() -> String {
    now_wib().format("%Y-%m-%dT%H:%M:%S+07:00").to_string()
}

pub(crate) fn today_wib_date() -> String {
    now_wib().format("%Y-%m-%d").to_string()
}

pub(crate) fn escape_html_attr(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

pub(crate) fn resolve_public_asset_url(site_url: &str, asset_url: &str) -> String {
    let trimmed_asset = asset_url.trim();
    if trimmed_asset.is_empty() {
        return String::new();
    }
    if trimmed_asset.starts_with("http://")
        || trimmed_asset.starts_with("https://")
        || trimmed_asset.starts_with("data:")
    {
        return trimmed_asset.to_string();
    }

    let clean_base = site_url.trim().trim_end_matches('/');
    if clean_base.is_empty() {
        if trimmed_asset.starts_with('/') {
            trimmed_asset.to_string()
        } else {
            format!("/{}", trimmed_asset)
        }
    } else if trimmed_asset.starts_with('/') {
        format!("{}{}", clean_base, trimmed_asset)
    } else {
        format!("{}/{}", clean_base, trimmed_asset)
    }
}

/// Mengekstrak nama file lokal yang valid dari URL "/uploads/<nama_file>"
pub(crate) fn extract_local_upload_filename(asset_url: &str) -> Option<String> {
    let trimmed = asset_url.trim();
    let without_query = trimmed.split('?').next().unwrap_or(trimmed);
    let rel = without_query.strip_prefix("/uploads/")?;
    if rel.is_empty() || rel.contains('/') || rel.contains('\\') || rel.contains("..") {
        return None;
    }
    let file_name = FsPath::new(rel).file_name()?.to_str()?;
    if file_name != rel {
        return None;
    }
    Some(file_name.to_string())
}

fn normalize_upload_path(asset_url: &str) -> String {
    match extract_local_upload_filename(asset_url) {
        Some(fname) => format!("/uploads/{}", fname),
        None => asset_url.trim().to_string(),
    }
}

/// Menghapus file fisik di folder ../web/uploads berdasarkan URL lokal
pub(crate) fn delete_uploaded_asset_file(asset_url: &str) {
    if let Some(file_name) = extract_local_upload_filename(asset_url) {
        let path = format!("../web/uploads/{}", file_name);
        if FsPath::new(&path).exists() {
            let _ = fs::remove_file(&path);
        }
    }
}

/// Menghapus file fisik di ../web/uploads hanya jika sudah tidak direferensikan di store_settings maupun menus
pub(crate) async fn delete_uploaded_asset_if_unused(pool: &SqlitePool, asset_url: &str) {
    let Some(file_name) = extract_local_upload_filename(asset_url) else {
        return;
    };
    let canonical = format!("/uploads/{}", file_name);

    let settings = load_store_settings_from_db(pool).await;
    let mut active_urls = vec![
        settings.header_logo_url,
        settings.header_banner_url,
        settings.notif_icon_url,
        settings.app_icon_url,
        settings.og_image_url,
        settings.qris_image_url,
        settings.stamp_sticker_url,
        settings.notif_sound,
        settings.customer_notif_sound,
    ];
    for banner in settings.promo_banners {
        active_urls.push(banner.image_url);
    }

    if active_urls
        .iter()
        .any(|u| normalize_upload_path(u) == canonical)
    {
        return;
    }

    let menu_refs: (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM menus WHERE image_url = ? OR image_url LIKE ? || '?%'",
    )
    .bind(&canonical)
    .bind(&canonical)
    .fetch_one(pool)
    .await
    .unwrap_or((0,));

    if menu_refs.0 > 0 {
        return;
    }

    delete_uploaded_asset_file(&canonical);
}

/// Dekoder Base64 mandiri untuk menyimpan gambar menu, logo, QRIS, stiker stamp, banner, dan audio notifikasi
pub(crate) fn decode_base64_payload(input: &str) -> Result<Vec<u8>, String> {
    let raw = match input.split_once(",") {
        Some((_, b64)) => b64,
        None => input,
    };

    let mut output = Vec::with_capacity(raw.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;

    for byte in raw.bytes() {
        let val = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            b' ' | b'\n' | b'\r' | b'\t' => continue,
            _ => return Err("Format karakter Base64 tidak valid".to_string()),
        };

        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            output.push(((buf >> bits) & 0xFF) as u8);
        }
    }

    Ok(output)
}

pub(crate) async fn load_store_settings_from_db(pool: &SqlitePool) -> StoreSettings {
    let rows: Vec<(String, String)> = sqlx::query_as("SELECT key, value FROM store_settings")
        .fetch_all(pool)
        .await
        .unwrap_or_default();

    let mut settings = StoreSettings {
        is_open: true,
        announcement: "Buka setiap hari mulai pukul 07.00 WIB. Pesan sekarang sebelum kuota habis!"
            .to_string(),
        store_name: "Hanin Cooking".to_string(),
        store_subtitle: "Nasi Daun Jeruk & Lauk Rumahan".to_string(),
        header_logo_url: String::new(),
        header_banner_url: String::new(),
        notif_icon_url: String::new(),
        app_icon_url: String::new(),
        site_url: String::new(),
        og_title: "Hanin Cooking — Nasi Daun Jeruk & Lauk Rumahan".to_string(),
        og_description: "Pesan Nasi Daun Jeruk hangat & aneka lauk rumahan langsung dari HP. Praktis, cepat, bisa antar atau ambil sendiri!".to_string(),
        og_image_url: String::new(),
        qris_image_url: String::new(),
        notif_sound: "chime".to_string(),
        customer_notif_sound: "bell".to_string(),
        notif_required: true,
        stamp_enabled: true,
        stamp_mode: "per_item".to_string(),
        stamp_value: 1,
        stamp_target: 10,
        stamp_reward_text: "Gratis 1 Porsi Nasi Daun Jeruk Pilihan".to_string(),
        stamp_reward_value: 13000,
        stamp_sticker_url: String::new(),
        promo_banners: Vec::new(),
        promo_slide_interval_ms: 4500,
    };

    for (k, v) in rows {
        match k.as_str() {
            "is_open" => settings.is_open = v == "true",
            "announcement" => settings.announcement = v,
            "store_name" => {
                if !v.trim().is_empty() {
                    settings.store_name = v;
                }
            }
            "store_subtitle" => settings.store_subtitle = v,
            "header_logo_url" => settings.header_logo_url = v,
            "header_banner_url" => settings.header_banner_url = v,
            "notif_icon_url" => settings.notif_icon_url = v,
            "app_icon_url" => settings.app_icon_url = v,
            "site_url" => settings.site_url = v,
            "og_title" => settings.og_title = v,
            "og_description" => settings.og_description = v,
            "og_image_url" => settings.og_image_url = v,
            "qris_image_url" => settings.qris_image_url = v,
            "notif_sound" => settings.notif_sound = v,
            "customer_notif_sound" => settings.customer_notif_sound = v,
            "notif_required" => settings.notif_required = v == "true",
            "stamp_enabled" => settings.stamp_enabled = v == "true",
            "stamp_mode" => settings.stamp_mode = v,
            "stamp_value" => settings.stamp_value = v.parse::<i64>().unwrap_or(1).max(1),
            "stamp_target" => settings.stamp_target = v.parse::<i64>().unwrap_or(10).max(1),
            "stamp_reward_text" => settings.stamp_reward_text = v,
            "stamp_reward_value" => {
                settings.stamp_reward_value = v.parse::<i64>().unwrap_or(13000).max(0)
            }
            "stamp_sticker_url" => settings.stamp_sticker_url = v,
            "promo_banners" => {
                settings.promo_banners =
                    serde_json::from_str::<Vec<PromoBannerItem>>(&v).unwrap_or_default();
            }
            "promo_slide_interval_ms" => {
                let parsed = v.parse::<i64>().unwrap_or(4500);
                settings.promo_slide_interval_ms = if parsed <= 0 {
                    0
                } else {
                    parsed.clamp(1000, 60000)
                };
            }
            _ => {}
        }
    }

    settings
}

/// Menghitung pemakaian kuota voucher hari ini (WIB). Voucher kelipatan memakai kuota sebanyak porsi;
/// pesanan lama tanpa catatan pemakaian dihitung 1 kuota. Pesanan dibatalkan tidak dihitung.
pub(crate) async fn voucher_used_today(pool: &SqlitePool, code_raw: &str) -> i64 {
    let code = code_raw.trim().to_uppercase();
    let today = today_wib_date();
    let row: (i64,) = sqlx::query_as(
        "SELECT COALESCE(SUM(COALESCE((SELECT SUM(vu.units) FROM voucher_usage vu WHERE vu.order_id = o.id AND UPPER(vu.voucher_code) = ?), 1)), 0) FROM orders o WHERE o.order_status != 'cancelled' AND substr(o.created_at, 1, 10) = ? AND (',' || REPLACE(UPPER(o.voucher_code), ' ', '') || ',') LIKE '%,' || ? || ',%'",
    )
    .bind(&code)
    .bind(&today)
    .bind(&code)
    .fetch_one(pool)
    .await
    .unwrap_or((0,));
    row.0
}

/// Menghitung dan memvalidasi satu kode voucher berdasarkan batas penggunaan harian WIB
pub(crate) async fn evaluate_voucher_discount(
    pool: &SqlitePool,
    code_raw: &str,
    subtotal: i64,
    user_id: Option<&str>,
    total_qty: i64,
) -> Result<(VoucherRecord, i64, i64), (String, &'static str)> {
    let code = code_raw.trim().to_uppercase();
    if code.is_empty() {
        return Err((
            "Kode voucher tidak boleh kosong".to_string(),
            "VOUCHER_INVALID",
        ));
    }

    let voucher_opt = sqlx::query_as::<_, VoucherRecord>(
        "SELECT id, code, description, discount_type, discount_value, min_order, daily_limit, auto_apply, multiply_by_qty, owner_user_id, is_active, created_at FROM vouchers WHERE UPPER(code) = ?",
    )
    .bind(&code)
    .fetch_optional(pool)
    .await
    .unwrap_or(None);

    let voucher = match voucher_opt {
        Some(v) => v,
        None => {
            return Err((
                "Kode voucher tidak ditemukan".to_string(),
                "VOUCHER_NOT_FOUND",
            ))
        }
    };

    if !voucher.owner_user_id.trim().is_empty() && Some(voucher.owner_user_id.as_str()) != user_id {
        return Err((
            "Voucher ini hanya dapat digunakan oleh pemilik akun".to_string(),
            "VOUCHER_OWNER_MISMATCH",
        ));
    }

    if !voucher.is_active {
        return Err((
            "Kode voucher sudah tidak aktif atau sudah terpakai".to_string(),
            "VOUCHER_EXHAUSTED",
        ));
    }

    if subtotal < voucher.min_order {
        return Err((
            format!(
                "Minimal belanja Rp {} untuk memakai voucher {}",
                voucher.min_order, voucher.code
            ),
            "VOUCHER_MIN_ORDER",
        ));
    }

    let used_today = voucher_used_today(pool, &code).await;
    if voucher.daily_limit > 0 && used_today >= voucher.daily_limit {
        return Err((
            "Kuota pemakaian voucher hari ini sudah habis".to_string(),
            "VOUCHER_EXHAUSTED",
        ));
    }

    // Voucher kelipatan: jumlah kelipatan = subtotal dibagi minimal order (dibulatkan ke bawah),
    // maksimal sebanyak porsi di keranjang, lalu dibatasi sisa kuota hari ini.
    // Contoh min. order 13.000: subtotal 24.000 = 1x, subtotal 26.000 = 2x.
    // Jika minimal order 0, kelipatan mengikuti jumlah porsi.
    let mut units: i64 = 1;
    if voucher.multiply_by_qty && voucher.discount_type != "percent" {
        let qty = total_qty.max(1);
        units = if voucher.min_order > 0 {
            (subtotal / voucher.min_order).clamp(1, qty)
        } else {
            qty
        };
        if voucher.daily_limit > 0 {
            units = units.min((voucher.daily_limit - used_today).max(1));
        }
    }

    let mut discount = if voucher.discount_type == "percent" {
        (subtotal * voucher.discount_value) / 100
    } else {
        voucher.discount_value.saturating_mul(units)
    };

    if discount < 0 {
        discount = 0;
    }
    if discount > subtotal {
        discount = subtotal;
    }

    Ok((voucher, discount, units))
}

/// Memvalidasi daftar kode voucher (1 atau beberapa sekaligus) secara berurutan pada subtotal berjalan
pub(crate) async fn evaluate_multi_vouchers(
    pool: &SqlitePool,
    codes_raw: &[String],
    subtotal: i64,
    user_id: Option<&str>,
    total_qty: i64,
) -> Result<(Vec<VoucherRecord>, i64, String, Vec<i64>), (String, &'static str)> {
    let mut seen = std::collections::HashSet::new();
    let mut ordered_codes = Vec::new();
    for raw in codes_raw {
        let c = raw.trim().to_uppercase();
        if !c.is_empty() && seen.insert(c.clone()) {
            ordered_codes.push(c);
        }
    }

    if ordered_codes.is_empty() {
        return Ok((Vec::new(), 0, String::new(), Vec::new()));
    }

    let mut applied_vouchers = Vec::new();
    let mut applied_units: Vec<i64> = Vec::new();
    let mut total_discount: i64 = 0;
    let mut remaining_subtotal = subtotal.max(0);

    for code in ordered_codes {
        let (voucher, disc, units) =
            evaluate_voucher_discount(pool, &code, remaining_subtotal, user_id, total_qty).await?;
        let capped_disc = disc.min(remaining_subtotal).max(0);
        remaining_subtotal = (remaining_subtotal - capped_disc).max(0);
        total_discount += capped_disc;
        applied_vouchers.push(voucher);
        applied_units.push(units);
    }

    let joined_codes = applied_vouchers
        .iter()
        .map(|v| v.code.clone())
        .collect::<Vec<_>>()
        .join(", ");

    Ok((applied_vouchers, total_discount, joined_codes, applied_units))
}

#[cfg(test)]
mod voucher_tests {
    use super::evaluate_multi_vouchers;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn voucher_test_pool() -> sqlx::SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("Database tes SQLite harus dapat dibuat");

        sqlx::query(
            "CREATE TABLE vouchers (id INTEGER PRIMARY KEY, code TEXT, description TEXT, discount_type TEXT, discount_value INTEGER, min_order INTEGER, daily_limit INTEGER, auto_apply BOOLEAN, multiply_by_qty BOOLEAN DEFAULT 0, owner_user_id TEXT, is_active BOOLEAN, created_at TEXT)",
        )
        .execute(&pool)
        .await
        .expect("Tabel voucher tes harus dapat dibuat");
        sqlx::query("CREATE TABLE orders (id TEXT, order_status TEXT, created_at TEXT, voucher_code TEXT)")
            .execute(&pool)
            .await
            .expect("Tabel pesanan tes harus dapat dibuat");
        sqlx::query("CREATE TABLE voucher_usage (order_id TEXT, voucher_code TEXT, units INTEGER)")
            .execute(&pool)
            .await
            .expect("Tabel pemakaian voucher tes harus dapat dibuat");

        pool
    }

    async fn insert_voucher(
        pool: &sqlx::SqlitePool,
        id: i64,
        code: &str,
        discount_type: &str,
        discount_value: i64,
        min_order: i64,
        owner_user_id: &str,
    ) {
        sqlx::query(
            "INSERT INTO vouchers (id, code, description, discount_type, discount_value, min_order, daily_limit, auto_apply, owner_user_id, is_active, created_at) VALUES (?, ?, '', ?, ?, ?, 10, 0, ?, 1, '')",
        )
        .bind(id)
        .bind(code)
        .bind(discount_type)
        .bind(discount_value)
        .bind(min_order)
        .bind(owner_user_id)
        .execute(pool)
        .await
        .expect("Voucher tes harus dapat disimpan");
    }

    #[tokio::test]
    async fn multi_voucher_minimum_uses_remaining_subtotal() {
        let pool = voucher_test_pool().await;
        insert_voucher(&pool, 1, "FIRST", "fixed", 50, 0, "").await;
        insert_voucher(&pool, 2, "SECOND", "fixed", 10, 60, "").await;

        let codes = vec!["FIRST".to_string(), "SECOND".to_string()];
        let result = evaluate_multi_vouchers(&pool, &codes, 100, None, 1).await;

        assert_eq!(
            result.unwrap_err().1,
            "VOUCHER_MIN_ORDER",
            "Voucher kedua harus dinilai dari subtotal setelah potongan voucher pertama"
        );
    }

    #[tokio::test]
    async fn owner_voucher_requires_matching_authenticated_user() {
        let pool = voucher_test_pool().await;
        insert_voucher(&pool, 1, "PUBLIC", "fixed", 10, 0, "").await;
        insert_voucher(&pool, 2, "PRIVATE", "fixed", 10, 0, "customer-1").await;

        let public_only = vec!["PUBLIC".to_string()];
        assert!(evaluate_multi_vouchers(&pool, &public_only, 100, None, 1)
            .await
            .is_ok());

        let owned_codes = vec!["PUBLIC".to_string(), "PRIVATE".to_string()];
        assert!(
            evaluate_multi_vouchers(&pool, &owned_codes, 100, Some("customer-1"), 1)
                .await
                .is_ok()
        );
        assert_eq!(
            evaluate_multi_vouchers(&pool, &owned_codes, 100, Some("customer-2"), 1)
                .await
                .unwrap_err()
                .1,
            "VOUCHER_OWNER_MISMATCH"
        );
        assert_eq!(
            evaluate_multi_vouchers(&pool, &owned_codes, 100, None, 1)
                .await
                .unwrap_err()
                .1,
            "VOUCHER_OWNER_MISMATCH"
        );
    }

    #[tokio::test]
    async fn multiply_voucher_scales_discount_and_units_by_quantity() {
        let pool = voucher_test_pool().await;
        insert_voucher(&pool, 1, "KALI", "fixed", 1000, 13000, "").await;
        sqlx::query("UPDATE vouchers SET multiply_by_qty = 1 WHERE id = 1")
            .execute(&pool)
            .await
            .expect("Voucher kelipatan tes harus dapat diubah");

        let codes = vec!["KALI".to_string()];
        // Subtotal 26.000 = 2x minimal order 13.000 -> 2 kelipatan
        let (_, discount, _, units) = evaluate_multi_vouchers(&pool, &codes, 26000, None, 2)
            .await
            .expect("Voucher kelipatan harus valid");
        assert_eq!(discount, 2000);
        assert_eq!(units, vec![2]);

        // Subtotal 24.000 (2 porsi) belum mencapai 2x minimal order -> hanya 1 kelipatan
        let (_, mid_discount, _, mid_units) = evaluate_multi_vouchers(&pool, &codes, 24000, None, 2)
            .await
            .expect("Voucher kelipatan harus valid");
        assert_eq!(mid_discount, 1000);
        assert_eq!(mid_units, vec![1]);

        let (_, one_discount, _, one_units) = evaluate_multi_vouchers(&pool, &codes, 13000, None, 1)
            .await
            .expect("Voucher kelipatan 1 porsi harus valid");
        assert_eq!(one_discount, 1000);
        assert_eq!(one_units, vec![1]);
    }
}

pub(crate) async fn attach_items_to_orders(
    pool: &SqlitePool,
    orders: Vec<OrderRecord>,
) -> Vec<OrderWithItems> {
    let mut result: Vec<OrderWithItems> = Vec::with_capacity(orders.len());
    for ord in orders {
        let items = sqlx::query_as::<_, OrderItemRecord>(
            "SELECT id, order_id, menu_id, menu_name, quantity, unit_price, unit_cost, item_notes, menu_category FROM order_items WHERE order_id = ? ORDER BY id ASC",
        )
        .bind(&ord.id)
        .fetch_all(pool)
        .await
        .unwrap_or_default();

        result.push(OrderWithItems { order: ord, items });
    }
    result
}