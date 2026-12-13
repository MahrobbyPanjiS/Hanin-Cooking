use crate::{
    auth::{auth_error, authenticate_headers, authenticated_response, has_authorization_header},
    models::*,
    push::{push_config, send_customer_status_push_notifications, send_order_push_notifications},
    utils::*,
};
use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use sqlx::SqlitePool;
use std::{collections::HashSet, fs, time::Duration};

#[derive(Deserialize)]
pub(crate) struct AutoVouchersQuery {
    pub(crate) user_id: Option<String>,
}

fn validate_variant_extra_price(variants_json: &str, requested_extra: i64) -> bool {
    if requested_extra == 0 {
        return true;
    }
    if requested_extra < 0 {
        return false;
    }
    let groups: Vec<MenuVariantGroup> =
        serde_json::from_str(variants_json).unwrap_or_default();
    if groups.is_empty() {
        return false;
    }

    let mut possible_sums: HashSet<i64> = HashSet::from([0]);
    for group in groups {
        let mut next_sums: HashSet<i64> = HashSet::new();
        if !group.required {
            next_sums.extend(possible_sums.iter().copied());
        }
        for s in &possible_sums {
            for opt in &group.options {
                next_sums.insert(s + opt.price_delta.max(0));
            }
        }
        possible_sums = next_sums;
    }

    possible_sums.contains(&requested_extra)
}

fn is_valid_og_raster_image(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("data:") {
        return false;
    }
    let path_only = lower.split(['?', '#']).next().unwrap_or("");
    !path_only.ends_with(".svg")
}

fn detect_og_image_mime(url: &str) -> Option<&'static str> {
    let lower = url.trim().to_ascii_lowercase();
    let path_only = lower.split(['?', '#']).next().unwrap_or("");
    if path_only.ends_with(".png") {
        Some("image/png")
    } else if path_only.ends_with(".jpg") || path_only.ends_with(".jpeg") {
        Some("image/jpeg")
    } else if path_only.ends_with(".webp") {
        Some("image/webp")
    } else if path_only.ends_with(".gif") {
        Some("image/gif")
    } else {
        None
    }
}

fn resolve_site_base_url(headers: &HeaderMap, configured_site_url: &str) -> String {
    let configured = configured_site_url.trim().trim_end_matches('/');
    if !configured.is_empty() {
        let lower = configured.to_ascii_lowercase();
        if lower.starts_with("http://") || lower.starts_with("https://") {
            return configured.to_string();
        }
        if lower.starts_with("localhost") || lower.starts_with("127.0.0.1") {
            return format!("http://{}", configured);
        }
        return format!("https://{}", configured);
    }

    let raw_host = headers
        .get("x-forwarded-host")
        .or_else(|| headers.get(header::HOST))
        .and_then(|val| val.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(str::trim)
        .unwrap_or("");

    if raw_host.is_empty() {
        return String::new();
    }

    let host_lower = raw_host.to_ascii_lowercase();
    let proto = headers
        .get("x-forwarded-proto")
        .and_then(|val| val.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|p| p == "http" || p == "https")
        .unwrap_or_else(|| {
            if host_lower.starts_with("localhost") || host_lower.starts_with("127.0.0.1") {
                "http".to_string()
            } else {
                "https".to_string()
            }
        });

    format!("{}://{}", proto, raw_host.trim_end_matches('/'))
}

/// Menyajikan index.html dengan meta Open Graph (preview WhatsApp), title, dan favicon dinamis dari pengaturan toko
pub(crate) async fn serve_dynamic_index(
    State(pool): State<SqlitePool>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let settings = load_store_settings_from_db(&pool).await;
    let mut html = fs::read_to_string("../web/index.html").unwrap_or_else(|_| {
        "<!DOCTYPE html><html><head></head><body>App tidak ditemukan</body></html>".to_string()
    });

    let store_name = if settings.store_name.trim().is_empty() {
        "Hanin Cooking".to_string()
    } else {
        settings.store_name.trim().to_string()
    };
    let page_title = if settings.store_subtitle.trim().is_empty() {
        store_name.clone()
    } else {
        format!("{} — {}", store_name, settings.store_subtitle.trim())
    };
    let og_title = if settings.og_title.trim().is_empty() {
        page_title.clone()
    } else {
        settings.og_title.trim().to_string()
    };
    let og_description = if settings.og_description.trim().is_empty() {
        if settings.announcement.trim().is_empty() {
            page_title.clone()
        } else {
            settings.announcement.trim().to_string()
        }
    } else {
        settings.og_description.trim().to_string()
    };

    let og_url = resolve_site_base_url(&headers, &settings.site_url);

    let mut chosen_og_img = String::new();
    for candidate in [
        settings.og_image_url.trim(),
        settings.header_banner_url.trim(),
        settings.app_icon_url.trim(),
        settings.header_logo_url.trim(),
    ] {
        if is_valid_og_raster_image(candidate) {
            chosen_og_img = candidate.to_string();
            break;
        }
    }

    if chosen_og_img.is_empty() {
        let fallback_menu_imgs: Vec<(String,)> = sqlx::query_as(
            "SELECT image_url FROM menus WHERE is_available = 1 AND TRIM(image_url) != '' ORDER BY sort_order ASC, id ASC LIMIT 10",
        )
        .fetch_all(&pool)
        .await
        .unwrap_or_default();

        for (img_url,) in fallback_menu_imgs {
            if is_valid_og_raster_image(&img_url) {
                chosen_og_img = img_url.trim().to_string();
                break;
            }
        }
    }

    let mut og_image = resolve_public_asset_url(&og_url, &chosen_og_img);
    if og_image.starts_with('/') && !og_url.is_empty() {
        og_image = format!("{}{}", og_url, og_image);
    }
    if !is_valid_og_raster_image(&og_image) {
        og_image.clear();
    }

    let raw_app_icon = if !settings.app_icon_url.trim().is_empty() {
        settings.app_icon_url.trim()
    } else if !settings.header_logo_url.trim().is_empty() {
        settings.header_logo_url.trim()
    } else {
        ""
    };

    if let (Some(t_start), Some(t_end)) = (html.find("<title>"), html.find("</title>")) {
        if t_end >= t_start {
            html.replace_range(
                t_start..t_end + "</title>".len(),
                &format!("<title>{}</title>", escape_html_attr(&page_title)),
            );
        }
    }

    if !raw_app_icon.is_empty() {
        let escaped_icon = escape_html_attr(raw_app_icon);
        if let Some(icon_start) = html.find("<link rel=\"icon\"") {
            if let Some(rel_end) = html[icon_start..].find('>') {
                html.replace_range(
                    icon_start..icon_start + rel_end + 1,
                    &format!(
                        "<link rel=\"icon\" href=\"{}\" />\n  <link rel=\"apple-touch-icon\" href=\"{}\" />",
                        escaped_icon, escaped_icon
                    ),
                );
            }
        }
    }

    let mut meta_tags = format!(
        "\n  <meta name=\"description\" content=\"{}\" />\n  <meta property=\"og:type\" content=\"website\" />\n  <meta property=\"og:site_name\" content=\"{}\" />\n  <meta property=\"og:title\" content=\"{}\" />\n  <meta property=\"og:description\" content=\"{}\" />\n  <meta name=\"twitter:card\" content=\"summary_large_image\" />\n  <meta name=\"twitter:title\" content=\"{}\" />\n  <meta name=\"twitter:description\" content=\"{}\" />",
        escape_html_attr(&og_description),
        escape_html_attr(&store_name),
        escape_html_attr(&og_title),
        escape_html_attr(&og_description),
        escape_html_attr(&og_title),
        escape_html_attr(&og_description),
    );

    if !og_url.is_empty() {
        meta_tags.push_str(&format!(
            "\n  <meta property=\"og:url\" content=\"{}\" />",
            escape_html_attr(&og_url)
        ));
    }

    if !og_image.is_empty() {
        let escaped_img = escape_html_attr(&og_image);
        meta_tags.push_str(&format!(
            "\n  <meta property=\"og:image\" content=\"{}\" />",
            escaped_img
        ));
        if og_image.to_ascii_lowercase().starts_with("https://") {
            meta_tags.push_str(&format!(
                "\n  <meta property=\"og:image:secure_url\" content=\"{}\" />",
                escaped_img
            ));
        }
        if let Some(mime_type) = detect_og_image_mime(&og_image) {
            meta_tags.push_str(&format!(
                "\n  <meta property=\"og:image:type\" content=\"{}\" />",
                mime_type
            ));
        }
        meta_tags.push_str(&format!(
            "\n  <meta property=\"og:image:width\" content=\"1200\" />\n  <meta property=\"og:image:height\" content=\"630\" />\n  <meta property=\"og:image:alt\" content=\"{}\" />\n  <meta name=\"twitter:image\" content=\"{}\" />",
            escape_html_attr(&og_title),
            escaped_img
        ));
    }

    if let Some(head_close) = html.find("</head>") {
        html.insert_str(head_close, &format!("{}\n", meta_tags));
    }

    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "text/html; charset=utf-8"),
            (header::CACHE_CONTROL, "no-cache, no-store, must-revalidate"),
        ],
        html,
    )
}

/// Menyajikan manifest.webmanifest dinamis agar ikon & nama PWA mengikuti pengaturan Admin
pub(crate) async fn serve_dynamic_manifest(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let settings = load_store_settings_from_db(&pool).await;
    let short_name = if settings.store_name.trim().is_empty() {
        "Hanin Cooking".to_string()
    } else {
        settings.store_name.trim().to_string()
    };
    let full_name = if settings.store_subtitle.trim().is_empty() {
        short_name.clone()
    } else {
        format!("{} — {}", short_name, settings.store_subtitle.trim())
    };
    let description = if settings.og_description.trim().is_empty() {
        full_name.clone()
    } else {
        settings.og_description.trim().to_string()
    };

    let chosen_icon = if !settings.app_icon_url.trim().is_empty() {
        settings.app_icon_url.trim().to_string()
    } else if !settings.header_logo_url.trim().is_empty() {
        settings.header_logo_url.trim().to_string()
    } else {
        "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'%3E%3Crect width='512' height='512' rx='112' fill='%230F241D'/%3E%3Cpath d='M160 336c0-80 64-152 192-160-8 128-80 192-160 192-24 0-32-16-32-32z' fill='%23E85D2A'/%3E%3C/svg%3E".to_string()
    };

    let icon_type = if chosen_icon.ends_with(".png") {
        "image/png"
    } else if chosen_icon.ends_with(".jpg") || chosen_icon.ends_with(".jpeg") {
        "image/jpeg"
    } else if chosen_icon.ends_with(".webp") {
        "image/webp"
    } else {
        "image/svg+xml"
    };

    let manifest = serde_json::json!({
        "name": full_name,
        "short_name": short_name,
        "description": description,
        "start_url": "/",
        "display": "standalone",
        "background_color": "#FAF7F0",
        "theme_color": "#0F241D",
        "orientation": "portrait",
        "icons": [
            {
                "src": chosen_icon,
                "sizes": "192x192 512x512",
                "type": icon_type,
                "purpose": "any maskable"
            }
        ]
    });

    (
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/manifest+json; charset=utf-8",
            ),
            (header::CACHE_CONTROL, "no-cache, no-store, must-revalidate"),
        ],
        manifest.to_string(),
    )
}

pub(crate) async fn health_check() -> impl IntoResponse {
    Json(HealthResponse {
        status: "ok".to_string(),
        store_name: "Hanin Cooking".to_string(),
        message: "Backend Rust Axum dan SQLite aktif".to_string(),
    })
}

/// Endpoint long-polling real-time untuk menerima pembaruan pesanan secara instan di Dapur, Admin, dan Pelanggan
pub(crate) async fn wait_order_events(
    State(app_state): State<AppState>,
    Query(params): Query<OrderEventsQuery>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let session = match authenticate_headers(&app_state.pool, &headers).await {
        Ok(session) => session,
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi pada stream pesanan: {err}");
            return auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            );
        }
    };
    if has_authorization_header(&headers) && session.is_none() {
        return auth_error(
            StatusCode::UNAUTHORIZED,
            "Sesi tidak valid atau telah berakhir",
        );
    }

    let guest_order_ids = params
        .order_ids
        .as_deref()
        .unwrap_or_default()
        .split(',')
        .take(40)
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .map(str::to_string)
        .collect::<std::collections::HashSet<_>>();
    let is_internal_user = session
        .as_ref()
        .map(|user| user.role == "staff" || user.role == "admin")
        .unwrap_or(false);
    let customer_id = session
        .as_ref()
        .filter(|user| user.role == "customer")
        .map(|user| user.id.as_str());

    let last_seq = params.last_seq.unwrap_or(0);
    let (current_seq, events) = app_state.order_notifier.snapshot_since(last_seq);
    let events = filter_order_events(events, is_internal_user, customer_id, &guest_order_ids);
    if last_seq == 0 || !events.is_empty() {
        return (
            StatusCode::OK,
            Json(OrderEventsResponse {
                current_seq,
                events,
            }),
        )
            .into_response();
    }

    let notified = app_state.order_notifier.notify.notified();
    let _ = tokio::time::timeout(Duration::from_secs(25), notified).await;

    let (next_seq, next_events) = app_state.order_notifier.snapshot_since(last_seq);
    let next_events =
        filter_order_events(next_events, is_internal_user, customer_id, &guest_order_ids);
    (
        StatusCode::OK,
        Json(OrderEventsResponse {
            current_seq: next_seq,
            events: next_events,
        }),
    )
        .into_response()
}

fn filter_order_events(
    events: Vec<OrderWithItems>,
    is_internal_user: bool,
    customer_id: Option<&str>,
    guest_order_ids: &std::collections::HashSet<String>,
) -> Vec<OrderWithItems> {
    if is_internal_user {
        return events;
    }

    events
        .into_iter()
        .filter(|event| {
            if let Some(user_id) = customer_id {
                event.order.user_id.as_deref() == Some(user_id)
            } else {
                guest_order_ids.contains(&event.order.id)
            }
        })
        .collect()
}

pub(crate) async fn get_store_status(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let settings = load_store_settings_from_db(&pool).await;
    Json(settings)
}

pub(crate) async fn get_all_menus(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let result = sqlx::query_as::<_, MenuItem>(
        "SELECT id, name, category, description, price, cost_price, image_url, is_available, daily_quota, earns_stamp, sort_order, variants_json FROM menus ORDER BY sort_order ASC, id ASC",
    )
    .fetch_all(&pool)
    .await;

    match result {
        Ok(menus) => (StatusCode::OK, Json(menus)).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

/// Mengembalikan daftar voucher aktif (termasuk voucher auto-apply dan voucher hasil klaim stamp milik user)
pub(crate) async fn list_auto_vouchers(
    State(pool): State<SqlitePool>,
    Query(params): Query<AutoVouchersQuery>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let session = match authenticate_headers(&pool, &headers).await {
        Ok(session) => session,
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi saat memuat voucher: {err}");
            return auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            );
        }
    };
    if has_authorization_header(&headers) && session.is_none() {
        return auth_error(
            StatusCode::UNAUTHORIZED,
            "Sesi tidak valid atau telah berakhir",
        );
    }

    let requested_user_id = params.user_id.unwrap_or_default();
    let requested_user_id = requested_user_id.trim();
    if !requested_user_id.is_empty()
        && session.as_ref().map(|user| user.id.as_str()) != Some(requested_user_id)
    {
        return auth_error(
            StatusCode::FORBIDDEN,
            "Voucher pengguna hanya dapat dilihat oleh pemilik akun",
        );
    }
    let uid = session
        .as_ref()
        .map(|user| user.id.as_str())
        .unwrap_or_default();

    let vouchers = if uid.is_empty() {
        sqlx::query_as::<_, VoucherRecord>(
            "SELECT id, code, description, discount_type, discount_value, min_order, daily_limit, auto_apply, multiply_by_qty, owner_user_id, is_active, created_at FROM vouchers WHERE is_active = 1 AND owner_user_id = '' ORDER BY id DESC",
        )
        .fetch_all(&pool)
        .await
        .unwrap_or_default()
    } else {
        sqlx::query_as::<_, VoucherRecord>(
            "SELECT id, code, description, discount_type, discount_value, min_order, daily_limit, auto_apply, multiply_by_qty, owner_user_id, is_active, created_at FROM vouchers WHERE is_active = 1 AND (owner_user_id = '' OR owner_user_id = ?) ORDER BY CASE WHEN owner_user_id = ? THEN 0 ELSE 1 END, id DESC",
        )
        .bind(&uid)
        .bind(&uid)
        .fetch_all(&pool)
        .await
        .unwrap_or_default()
    };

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

pub(crate) async fn validate_voucher(
    State(pool): State<SqlitePool>,
    headers: HeaderMap,
    Json(payload): Json<ValidateVoucherRequest>,
) -> impl IntoResponse {
    let session = match authenticate_headers(&pool, &headers).await {
        Ok(session) => session,
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi saat memeriksa voucher: {err}");
            return auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            );
        }
    };
    if has_authorization_header(&headers) && session.is_none() {
        return auth_error(
            StatusCode::UNAUTHORIZED,
            "Sesi tidak valid atau telah berakhir",
        );
    }

    let mut codes: Vec<String> = payload.codes.unwrap_or_default();
    if let Some(single) = payload.code {
        if !single.trim().is_empty() {
            codes.push(single);
        }
    }

    if codes.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Kode voucher tidak boleh kosong" })),
        )
            .into_response();
    }

    match evaluate_multi_vouchers(
        &pool,
        &codes,
        payload.subtotal,
        session.as_ref().map(|user| user.id.as_str()),
        payload.total_qty.unwrap_or(1).max(1),
    )
    .await
    {
        Ok((applied_vouchers, discount_amount, joined_codes, _units)) => {
            let primary = applied_vouchers.last().cloned();
            (
                StatusCode::OK,
                Json(serde_json::json!({
                    "valid": true,
                    "discount_amount": discount_amount,
                    "final_total": (payload.subtotal - discount_amount).max(0),
                    "codes": applied_vouchers.iter().map(|v| v.code.clone()).collect::<Vec<_>>(),
                    "joined_code": joined_codes,
                    "vouchers": applied_vouchers,
                    "voucher": primary
                })),
            )
                .into_response()
        }
        Err((msg, err_code)) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": msg, "code": err_code })),
        )
            .into_response(),
    }
}

/// Menukarkan stamp member sesuai target menjadi 1 voucher diskon unik yang valid
pub(crate) async fn claim_stamp_voucher(
    State(pool): State<SqlitePool>,
    Path(user_id): Path<String>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let session = match authenticate_headers(&pool, &headers).await {
        Ok(Some(session)) => session,
        Ok(None) => {
            return auth_error(StatusCode::UNAUTHORIZED, "Sesi pengguna wajib tersedia");
        }
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi saat klaim stamp: {err}");
            return auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            );
        }
    };
    if session.id != user_id || session.role != "customer" {
        return auth_error(
            StatusCode::FORBIDDEN,
            "Stamp hanya dapat diklaim oleh pemilik akun pelanggan",
        );
    }

    let settings = load_store_settings_from_db(&pool).await;
    if !settings.stamp_enabled {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Sistem stamp sedang dinonaktifkan" })),
        )
            .into_response();
    }

    let user_opt = sqlx::query_as::<_, UserAccount>(
        "SELECT id, name, phone, role, default_address, stamps, created_at FROM users WHERE id = ?",
    )
    .bind(&user_id)
    .fetch_optional(&pool)
    .await
    .unwrap_or(None);

    let user = match user_opt {
        Some(u) => u,
        None => {
            return (
                StatusCode::NOT_FOUND,
                Json(serde_json::json!({ "error": "Akun pengguna tidak ditemukan" })),
            )
                .into_response();
        }
    };

    let target = settings.stamp_target.max(1);
    if user.stamps < target {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": format!("Stamp belum cukup! Butuh {} stamp untuk klaim voucher.", target)
            })),
        )
            .into_response();
    }

    let reward_amount = settings.stamp_reward_value.max(1000);
    let random_suffix = uuid::Uuid::new_v4().to_string().replace('-', "")[..6].to_uppercase();
    let voucher_code = format!("STAMP{}", random_suffix);
    let description = if settings.stamp_reward_text.trim().is_empty() {
        format!("Voucher Reward {} Stamp", target)
    } else {
        format!(
            "Reward {} Stamp: {}",
            target,
            settings.stamp_reward_text.trim()
        )
    };
    let created_at = now_wib_rfc3339();

    let deduct_res =
        sqlx::query("UPDATE users SET stamps = stamps - ? WHERE id = ? AND stamps >= ?")
            .bind(target)
            .bind(&user_id)
            .bind(target)
            .execute(&pool)
            .await;

    if deduct_res.map(|r| r.rows_affected()).unwrap_or(0) == 0 {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Gagal memotong stamp, silakan coba lagi" })),
        )
            .into_response();
    }

    let insert_voucher = sqlx::query(
        "INSERT INTO vouchers (code, description, discount_type, discount_value, min_order, daily_limit, auto_apply, owner_user_id, is_active, created_at) VALUES (?, ?, 'fixed', ?, 0, 1, 0, ?, 1, ?)",
    )
    .bind(&voucher_code)
    .bind(&description)
    .bind(reward_amount)
    .bind(&user_id)
    .bind(&created_at)
    .execute(&pool)
    .await;

    if let Err(err) = insert_voucher {
        let _ = sqlx::query("UPDATE users SET stamps = stamps + ? WHERE id = ?")
            .bind(target)
            .bind(&user_id)
            .execute(&pool)
            .await;
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("Gagal membuat voucher: {}", err) })),
        )
            .into_response();
    }

    let updated_user = sqlx::query_as::<_, UserAccount>(
        "SELECT id, name, phone, role, default_address, stamps, created_at FROM users WHERE id = ?",
    )
    .bind(&user_id)
    .fetch_one(&pool)
    .await
    .unwrap();

    let created_voucher = sqlx::query_as::<_, VoucherRecord>(
        "SELECT id, code, description, discount_type, discount_value, min_order, daily_limit, auto_apply, multiply_by_qty, owner_user_id, is_active, created_at FROM vouchers WHERE code = ?",
    )
    .bind(&voucher_code)
    .fetch_one(&pool)
    .await
    .unwrap();

    (
        StatusCode::CREATED,
        Json(serde_json::json!({
            "message": format!("Berhasil klaim {} stamp menjadi voucher {}!", target, voucher_code),
            "user": updated_user,
            "voucher": created_voucher
        })),
    )
        .into_response()
}

pub(crate) async fn register_customer(
    State(pool): State<SqlitePool>,
    Json(payload): Json<RegisterRequest>,
) -> impl IntoResponse {
    let name = payload.name.trim().to_string();
    let phone = payload.phone.trim().to_string();
    let pin = payload.pin.trim().to_string();
    let default_address = payload
        .default_address
        .unwrap_or_default()
        .trim()
        .to_string();

    if name.is_empty() || phone.is_empty() || pin.len() < 4 {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Nama, nomor telepon, dan PIN minimal 4 digit wajib diisi" })),
        )
            .into_response();
    }

    let id = uuid::Uuid::new_v4().to_string();
    let created_at = now_wib_rfc3339();

    let insert_result = sqlx::query(
        "INSERT INTO users (id, name, phone, pin, role, default_address, stamps, created_at) VALUES (?, ?, ?, ?, 'customer', ?, 0, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&phone)
    .bind(&pin)
    .bind(&default_address)
    .bind(&created_at)
    .execute(&pool)
    .await;

    match insert_result {
        Ok(_) => {
            let session_token = match crate::auth::create_session(&pool, &id).await {
                Ok(token) => token,
                Err(err) => {
                    let _ = sqlx::query("DELETE FROM users WHERE id = ?")
                        .bind(&id)
                        .execute(&pool)
                        .await;
                    eprintln!("Gagal membuat sesi untuk akun baru: {err}");
                    return auth_error(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "Akun berhasil dibuat, tetapi sesi login gagal dibuat",
                    );
                }
            };
            let user = UserAccount {
                id,
                name,
                phone,
                role: "customer".to_string(),
                default_address,
                stamps: 0,
                created_at,
            };
            (
                StatusCode::CREATED,
                Json(authenticated_response(user, session_token)),
            )
                .into_response()
        }
        Err(_) => (
            StatusCode::CONFLICT,
            Json(serde_json::json!({ "error": "Nomor telepon sudah terdaftar. Silakan langsung masuk." })),
        )
            .into_response(),
    }
}

pub(crate) async fn login_user(
    State(pool): State<SqlitePool>,
    Json(payload): Json<LoginRequest>,
) -> impl IntoResponse {
    let phone = payload.phone.trim();
    let pin = payload.pin.trim();

    let user_result = sqlx::query_as::<_, UserAccount>(
        "SELECT id, name, phone, role, default_address, stamps, created_at FROM users WHERE phone = ? AND pin = ?",
    )
    .bind(phone)
    .bind(pin)
    .fetch_optional(&pool)
    .await;

    match user_result {
        Ok(Some(user)) => match crate::auth::create_session(&pool, &user.id).await {
            Ok(session_token) => (
                StatusCode::OK,
                Json(authenticated_response(user, session_token)),
            )
                .into_response(),
            Err(err) => {
                eprintln!("Gagal membuat sesi saat login: {err}");
                auth_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Login berhasil diverifikasi, tetapi sesi gagal dibuat",
                )
            }
        },
        Ok(None) => (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Nomor telepon atau PIN salah" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn get_user_profile(
    State(pool): State<SqlitePool>,
    Path(user_id): Path<String>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let session = match authenticate_headers(&pool, &headers).await {
        Ok(Some(session)) => session,
        Ok(None) => {
            return auth_error(StatusCode::UNAUTHORIZED, "Sesi pengguna wajib tersedia");
        }
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi saat memuat profil: {err}");
            return auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            );
        }
    };
    if session.id != user_id && session.role != "admin" {
        return auth_error(
            StatusCode::FORBIDDEN,
            "Profil hanya dapat diakses pemilik akun",
        );
    }

    let user_result = sqlx::query_as::<_, UserAccount>(
        "SELECT id, name, phone, role, default_address, stamps, created_at FROM users WHERE id = ?",
    )
    .bind(&user_id)
    .fetch_optional(&pool)
    .await;

    match user_result {
        Ok(Some(user)) => (StatusCode::OK, Json(user)).into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Pengguna tidak ditemukan" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn update_user_profile(
    State(pool): State<SqlitePool>,
    Path(user_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UpdateProfileRequest>,
) -> impl IntoResponse {
    let session = match authenticate_headers(&pool, &headers).await {
        Ok(Some(session)) => session,
        Ok(None) => {
            return auth_error(StatusCode::UNAUTHORIZED, "Sesi pengguna wajib tersedia");
        }
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi saat memperbarui profil: {err}");
            return auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            );
        }
    };
    if session.id != user_id && session.role != "admin" {
        return auth_error(
            StatusCode::FORBIDDEN,
            "Profil hanya dapat diperbarui pemilik akun",
        );
    }

    let name = payload.name.trim().to_string();
    let address = payload.default_address.trim().to_string();

    if name.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Nama tidak boleh kosong" })),
        )
            .into_response();
    }

    if let Some(new_pin) = payload.pin {
        let trimmed_pin = new_pin.trim();
        if !trimmed_pin.is_empty() {
            if trimmed_pin.len() < 4 {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(serde_json::json!({ "error": "PIN baru minimal 4 digit" })),
                )
                    .into_response();
            }
            let _ =
                sqlx::query("UPDATE users SET name = ?, default_address = ?, pin = ? WHERE id = ?")
                    .bind(&name)
                    .bind(&address)
                    .bind(trimmed_pin)
                    .bind(&user_id)
                    .execute(&pool)
                    .await;
        } else {
            let _ = sqlx::query("UPDATE users SET name = ?, default_address = ? WHERE id = ?")
                .bind(&name)
                .bind(&address)
                .bind(&user_id)
                .execute(&pool)
                .await;
        }
    } else {
        let _ = sqlx::query("UPDATE users SET name = ?, default_address = ? WHERE id = ?")
            .bind(&name)
            .bind(&address)
            .bind(&user_id)
            .execute(&pool)
            .await;
    }

    match sqlx::query_as::<_, UserAccount>(
        "SELECT id, name, phone, role, default_address, stamps, created_at FROM users WHERE id = ?",
    )
    .bind(&user_id)
    .fetch_optional(&pool)
    .await
    {
        Ok(Some(user)) => (StatusCode::OK, Json(user)).into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Pengguna tidak ditemukan" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn create_order(
    State(app_state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateOrderRequest>,
) -> impl IntoResponse {
    let pool = &app_state.pool;
    let session = match authenticate_headers(pool, &headers).await {
        Ok(session) => session,
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi saat membuat pesanan: {err}");
            return auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            );
        }
    };
    if has_authorization_header(&headers) && session.is_none() {
        return auth_error(
            StatusCode::UNAUTHORIZED,
            "Sesi tidak valid atau telah berakhir",
        );
    }

    let order_user_id = match (payload.user_id.as_deref(), session.as_ref()) {
        (Some(requested_id), Some(authenticated)) if requested_id == authenticated.id => {
            Some(authenticated.id.clone())
        }
        (Some(_), Some(_)) => {
            return auth_error(
                StatusCode::FORBIDDEN,
                "Pesanan tidak dapat dibuat atas nama pengguna lain",
            );
        }
        (Some(_), None) => {
            return auth_error(StatusCode::UNAUTHORIZED, "Sesi pengguna wajib tersedia");
        }
        (None, Some(authenticated)) => Some(authenticated.id.clone()),
        (None, None) => None,
    };

    let settings = load_store_settings_from_db(pool).await;
    if !settings.is_open {
        let title = if settings.store_name.trim().is_empty() {
            "Hanin Cooking"
        } else {
            settings.store_name.trim()
        };
        return (
            StatusCode::BAD_REQUEST,
            Json(
                serde_json::json!({ "error": format!("Maaf, {} sedang tutup sementara.", title) }),
            ),
        )
            .into_response();
    }

    if payload.items.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Keranjang pesanan masih kosong" })),
        )
            .into_response();
    }

    if payload.customer_name.trim().is_empty() || payload.delivery_location.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Nama pemesan dan alamat/keterangan wajib diisi" })),
        )
            .into_response();
    }

    let mut validated_items: Vec<(MenuItem, i64, String, i64)> = Vec::new();
    let mut subtotal_amount: i64 = 0;
    let mut total_cost: i64 = 0;

    for item in &payload.items {
        if item.quantity <= 0 {
            continue;
        }

        let menu_opt = sqlx::query_as::<_, MenuItem>(
            "SELECT id, name, category, description, price, cost_price, image_url, is_available, daily_quota, earns_stamp, sort_order, variants_json FROM menus WHERE id = ?",
        )
        .bind(item.menu_id)
        .fetch_optional(pool)
        .await
        .unwrap_or(None);

        let menu = match menu_opt {
            Some(m) => m,
            None => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(serde_json::json!({ "error": format!("Menu ID {} tidak ditemukan", item.menu_id) })),
                )
                    .into_response();
            }
        };

        let extra_price = item.variant_extra_price.unwrap_or(0);
        if !validate_variant_extra_price(&menu.variants_json, extra_price) {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "error": format!("Pilihan varian untuk '{}' tidak valid", menu.name)
                })),
            )
                .into_response();
        }

        if !menu.is_available || menu.daily_quota < item.quantity {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "error": format!("Stok/kuota untuk '{}' tidak mencukupi (sisa {})", menu.name, menu.daily_quota)
                })),
            )
                .into_response();
        }

        let effective_unit_price = menu.price + extra_price.max(0);
        subtotal_amount += effective_unit_price * item.quantity;
        total_cost += menu.cost_price * item.quantity;
        validated_items.push((
            menu,
            item.quantity,
            item.item_notes.clone().unwrap_or_default(),
            effective_unit_price,
        ));
    }

    if validated_items.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Tidak ada item valid di dalam pesanan" })),
        )
            .into_response();
    }

    // Kumpulkan daftar kode voucher (mendukung multi-voucher sekaligus)
    let mut requested_codes: Vec<String> = payload.voucher_codes.unwrap_or_default();
    if let Some(single_code) = payload.voucher_code {
        for part in single_code.split(',') {
            let trimmed = part.trim();
            if !trimmed.is_empty() {
                requested_codes.push(trimmed.to_string());
            }
        }
    }

    let total_qty: i64 = validated_items.iter().map(|(_, qty, _, _)| *qty).sum();
    let (applied_vouchers, discount_amount, applied_voucher_code, applied_units) = match evaluate_multi_vouchers(
        pool,
        &requested_codes,
        subtotal_amount,
        session.as_ref().map(|user| user.id.as_str()),
        total_qty,
    )
    .await
    {
        Ok(res) => res,
        Err((err_msg, err_code)) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": err_msg, "code": err_code })),
            )
                .into_response();
        }
    };

    let final_total_amount = (subtotal_amount - discount_amount).max(0);
    let today_prefix = today_wib_date();
    let max_queue: (Option<i64>,) =
        sqlx::query_as("SELECT MAX(queue_number) FROM orders WHERE substr(created_at, 1, 10) = ?")
            .bind(&today_prefix)
            .fetch_one(pool)
            .await
            .unwrap_or((None,));

    let queue_number = max_queue.0.unwrap_or(0) + 1;
    let order_id = uuid::Uuid::new_v4().to_string();
    let created_at = now_wib_rfc3339();
    let order_mode = payload.order_mode.unwrap_or_else(|| "delivery".to_string());
    let payment_method = payload.payment_method.unwrap_or_else(|| "cash".to_string());
    let customer_phone = payload.customer_phone.unwrap_or_default();
    let cash_tendered = payload.cash_tendered.unwrap_or(0).max(0);
    let notes = payload.notes.unwrap_or_default();

    let insert_order = sqlx::query(
        r#"
        INSERT INTO orders (
            id, queue_number, user_id, customer_name, customer_phone,
            delivery_location, order_mode, payment_method, payment_status,
            order_status, total_amount, total_cost, discount_amount,
            voucher_code, cash_tendered, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', 'queued', ?, ?, ?, ?, ?, ?, ?)
        "#,
    )
    .bind(&order_id)
    .bind(queue_number)
    .bind(&order_user_id)
    .bind(payload.customer_name.trim())
    .bind(customer_phone.trim())
    .bind(payload.delivery_location.trim())
    .bind(&order_mode)
    .bind(&payment_method)
    .bind(final_total_amount)
    .bind(total_cost)
    .bind(discount_amount)
    .bind(&applied_voucher_code)
    .bind(cash_tendered)
    .bind(notes.trim())
    .bind(&created_at)
    .execute(pool)
    .await;

    if let Err(err) = insert_order {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response();
    }

    // Catat pemakaian kuota voucher (voucher kelipatan memotong kuota sebanyak porsi)
    for (v, units) in applied_vouchers.iter().zip(applied_units.iter()) {
        let _ = sqlx::query("INSERT INTO voucher_usage (order_id, voucher_code, units) VALUES (?, ?, ?)")
            .bind(&order_id)
            .bind(v.code.to_uppercase())
            .bind(*units)
            .execute(pool)
            .await;
    }

    // Jika ada voucher hasil klaim stamp (sekali pakai) yang digunakan, nonaktifkan agar tidak terpakai dua kali
    for v in &applied_vouchers {
        if !v.owner_user_id.trim().is_empty() && v.daily_limit <= 1 {
            let _ = sqlx::query("UPDATE vouchers SET is_active = 0 WHERE id = ?")
                .bind(v.id)
                .execute(pool)
                .await;
        }
    }

    let mut saved_items: Vec<OrderItemRecord> = Vec::new();
    for (menu, qty, item_note, effective_unit_price) in validated_items {
        let res = sqlx::query(
            "INSERT INTO order_items (order_id, menu_id, menu_name, quantity, unit_price, unit_cost, item_notes, menu_category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&order_id)
        .bind(menu.id)
        .bind(&menu.name)
        .bind(qty)
        .bind(effective_unit_price)
        .bind(menu.cost_price)
        .bind(item_note.trim())
        .bind(&menu.category)
        .execute(pool)
        .await;

        let inserted_id = res.map(|r| r.last_insert_rowid()).unwrap_or(0);

        let _ = sqlx::query(
            "UPDATE menus SET daily_quota = daily_quota - ?, is_available = CASE WHEN (daily_quota - ?) <= 0 THEN 0 ELSE is_available END WHERE id = ?",
        )
        .bind(qty)
        .bind(qty)
        .bind(menu.id)
        .execute(pool)
        .await;

        saved_items.push(OrderItemRecord {
            id: inserted_id,
            order_id: order_id.clone(),
            menu_id: menu.id,
            menu_name: menu.name,
            quantity: qty,
            unit_price: effective_unit_price,
            unit_cost: menu.cost_price,
            item_notes: item_note.trim().to_string(),
            menu_category: menu.category.clone(),
        });
    }

    let order_record = OrderRecord {
        id: order_id,
        queue_number,
        user_id: order_user_id,
        customer_name: payload.customer_name.trim().to_string(),
        customer_phone: customer_phone.trim().to_string(),
        delivery_location: payload.delivery_location.trim().to_string(),
        order_mode,
        payment_method,
        payment_status: "unpaid".to_string(),
        order_status: "queued".to_string(),
        total_amount: final_total_amount,
        total_cost,
        discount_amount,
        voucher_code: applied_voucher_code,
        cash_tendered,
        notes: notes.trim().to_string(),
        created_at,
        payment_proof_file: String::new(),
        payment_proof_at: String::new(),
        payment_confirmed_by: String::new(),
        payment_confirmed_at: String::new(),
    };

    let order_with_items = OrderWithItems {
        order: order_record.clone(),
        items: saved_items,
    };

    app_state.order_notifier.publish(order_with_items.clone());

    if push_config().is_some() {
        let push_pool = app_state.pool.clone();
        let push_order = order_record;
        tokio::spawn(async move {
            send_order_push_notifications(push_pool, push_order).await;
        });
    }

    (StatusCode::CREATED, Json(order_with_items)).into_response()
}

pub(crate) async fn list_orders(
    State(pool): State<SqlitePool>,
    Query(params): Query<OrdersQuery>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let session = match authenticate_headers(&pool, &headers).await {
        Ok(session) => session,
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi saat memuat pesanan: {err}");
            return auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            );
        }
    };
    if has_authorization_header(&headers) && session.is_none() {
        return auth_error(
            StatusCode::UNAUTHORIZED,
            "Sesi tidak valid atau telah berakhir",
        );
    }

    let is_internal_user = session
        .as_ref()
        .map(|user| user.role == "staff" || user.role == "admin")
        .unwrap_or(false);
    if let Some(requested_user_id) = params.user_id.as_deref() {
        if !is_internal_user
            && session.as_ref().map(|user| user.id.as_str()) != Some(requested_user_id)
        {
            return auth_error(
                if session.is_some() {
                    StatusCode::FORBIDDEN
                } else {
                    StatusCode::UNAUTHORIZED
                },
                "Riwayat hanya dapat diakses pemilik akun",
            );
        }
    } else if params.ids.is_none() && !is_internal_user {
        return auth_error(
            if session.is_some() {
                StatusCode::FORBIDDEN
            } else {
                StatusCode::UNAUTHORIZED
            },
            "Daftar seluruh pesanan hanya dapat diakses staf",
        );
    }

    let orders: Vec<OrderRecord> = if let Some(uid) = params.user_id {
        let sql = format!(
            "SELECT {} FROM orders WHERE user_id = ? ORDER BY created_at DESC",
            ORDER_SELECT_COLS
        );
        sqlx::query_as::<_, OrderRecord>(&sql)
            .bind(uid)
            .fetch_all(&pool)
            .await
            .unwrap_or_default()
    } else if let Some(ids_csv) = params.ids {
        let id_list: Vec<String> = ids_csv
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        if id_list.is_empty() {
            Vec::new()
        } else {
            let mut collected = Vec::new();
            let customer_id = session
                .as_ref()
                .filter(|user| user.role == "customer")
                .map(|user| user.id.as_str());
            let sql = if customer_id.is_some() {
                format!(
                    "SELECT {} FROM orders WHERE id = ? AND user_id = ?",
                    ORDER_SELECT_COLS
                )
            } else {
                format!("SELECT {} FROM orders WHERE id = ?", ORDER_SELECT_COLS)
            };
            for oid in id_list {
                let mut query = sqlx::query_as::<_, OrderRecord>(&sql).bind(oid);
                if let Some(user_id) = customer_id {
                    query = query.bind(user_id);
                }
                if let Ok(Some(ord)) = query.fetch_optional(&pool).await {
                    collected.push(ord);
                }
            }
            collected.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            collected
        }
    } else if params.active_only.unwrap_or(false) {
        let sql = format!(
            "SELECT {} FROM orders WHERE order_status IN ('queued', 'cooking', 'delivering') ORDER BY created_at ASC, queue_number ASC",
            ORDER_SELECT_COLS
        );
        sqlx::query_as::<_, OrderRecord>(&sql)
            .fetch_all(&pool)
            .await
            .unwrap_or_default()
    } else if let Some(days) = params.days.filter(|d| *d > 0) {
        let today_str = today_wib_date();
        let cutoff_str = match chrono::NaiveDate::parse_from_str(&today_str, "%Y-%m-%d") {
            Ok(naive_today) => {
                let offset_days = (days - 1).max(0);
                (naive_today - chrono::Duration::days(offset_days))
                    .format("%Y-%m-%d")
                    .to_string()
            }
            Err(_) => today_str,
        };
        let sql = format!(
            "SELECT {} FROM orders WHERE substr(created_at, 1, 10) >= ? ORDER BY created_at DESC",
            ORDER_SELECT_COLS
        );
        sqlx::query_as::<_, OrderRecord>(&sql)
            .bind(&cutoff_str)
            .fetch_all(&pool)
            .await
            .unwrap_or_default()
    } else if params.all.unwrap_or(false) {
        let sql = format!(
            "SELECT {} FROM orders ORDER BY created_at DESC",
            ORDER_SELECT_COLS
        );
        sqlx::query_as::<_, OrderRecord>(&sql)
            .fetch_all(&pool)
            .await
            .unwrap_or_default()
    } else {
        let sql = format!(
            "SELECT {} FROM orders ORDER BY created_at DESC LIMIT 300",
            ORDER_SELECT_COLS
        );
        sqlx::query_as::<_, OrderRecord>(&sql)
            .fetch_all(&pool)
            .await
            .unwrap_or_default()
    };

    let result = attach_items_to_orders(&pool, orders).await;
    (StatusCode::OK, Json(result)).into_response()
}

pub(crate) async fn get_order_detail(
    State(pool): State<SqlitePool>,
    Path(order_id): Path<String>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let session = match authenticate_headers(&pool, &headers).await {
        Ok(session) => session,
        Err(err) => {
            eprintln!("Gagal memvalidasi sesi saat memuat rincian pesanan: {err}");
            return auth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memvalidasi sesi pengguna",
            );
        }
    };
    if has_authorization_header(&headers) && session.is_none() {
        return auth_error(
            StatusCode::UNAUTHORIZED,
            "Sesi tidak valid atau telah berakhir",
        );
    }

    let customer_id = session
        .as_ref()
        .filter(|user| user.role == "customer")
        .map(|user| user.id.as_str());
    let sql = if customer_id.is_some() {
        format!(
            "SELECT {} FROM orders WHERE id = ? AND user_id = ?",
            ORDER_SELECT_COLS
        )
    } else {
        format!("SELECT {} FROM orders WHERE id = ?", ORDER_SELECT_COLS)
    };
    let mut query = sqlx::query_as::<_, OrderRecord>(&sql).bind(&order_id);
    if let Some(user_id) = customer_id {
        query = query.bind(user_id);
    }
    let ord_opt = query.fetch_optional(&pool).await.unwrap_or(None);

    match ord_opt {
        Some(ord) => {
            let items = sqlx::query_as::<_, OrderItemRecord>(
                "SELECT id, order_id, menu_id, menu_name, quantity, unit_price, unit_cost, item_notes, menu_category FROM order_items WHERE order_id = ? ORDER BY id ASC",
            )
            .bind(&ord.id)
            .fetch_all(&pool)
            .await
            .unwrap_or_default();

            (StatusCode::OK, Json(OrderWithItems { order: ord, items })).into_response()
        }
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Pesanan tidak ditemukan" })),
        )
            .into_response(),
    }
}

pub(crate) async fn update_order_status(
    State(app_state): State<AppState>,
    Path(order_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UpdateOrderStatusRequest>,
) -> impl IntoResponse {
    let pool = &app_state.pool;
    let sql = format!("SELECT {} FROM orders WHERE id = ?", ORDER_SELECT_COLS);
    let existing = sqlx::query_as::<_, OrderRecord>(&sql)
        .bind(&order_id)
        .fetch_optional(pool)
        .await
        .unwrap_or(None);

    let ord = match existing {
        Some(o) => o,
        None => {
            return (
                StatusCode::NOT_FOUND,
                Json(serde_json::json!({ "error": "Pesanan tidak ditemukan" })),
            )
                .into_response();
        }
    };

    let previous_status = ord.order_status.clone();
    let new_order_status = payload
        .order_status
        .unwrap_or_else(|| ord.order_status.clone());
    let new_payment_status = payload
        .payment_status
        .unwrap_or_else(|| ord.payment_status.clone());

    // Aturan QRIS: pembayaran baru boleh dikonfirmasi setelah bukti dilampirkan,
    // dan pesanan QRIS tidak boleh diselesaikan sebelum pembayarannya terkonfirmasi.
    let is_qris = ord.payment_method.eq_ignore_ascii_case("qris");
    if is_qris && new_payment_status == "paid" && ord.payment_proof_file.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": "Bukti pembayaran QRIS belum dilampirkan. Pembayaran belum bisa dikonfirmasi."
            })),
        )
            .into_response();
    }
    if is_qris && new_order_status == "completed" && new_payment_status != "paid" {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "error": "Pembayaran QRIS belum dikonfirmasi. Cek bukti pembayaran lalu konfirmasi sebelum menyelesaikan pesanan."
            })),
        )
            .into_response();
    }

    // Catat siapa yang mengonfirmasi pembayaran (jejak untuk dapur & owner)
    let (confirmed_by, confirmed_at) = if new_payment_status == "paid" {
        if ord.payment_status == "paid" && !ord.payment_confirmed_by.is_empty() {
            (ord.payment_confirmed_by.clone(), ord.payment_confirmed_at.clone())
        } else {
            let who = match authenticate_headers(pool, &headers).await {
                Ok(Some(session)) => {
                    let name: Option<(String,)> =
                        sqlx::query_as("SELECT name FROM users WHERE id = ?")
                            .bind(&session.id)
                            .fetch_optional(pool)
                            .await
                            .unwrap_or(None);
                    let role_label = if session.role == "admin" { "Owner" } else { "Dapur" };
                    format!(
                        "{} ({})",
                        name.map(|n| n.0).unwrap_or_default(),
                        role_label
                    )
                }
                _ => String::new(),
            };
            (who, now_wib_rfc3339())
        }
    } else {
        (String::new(), String::new())
    };

    let _ = sqlx::query(
        "UPDATE orders SET order_status = ?, payment_status = ?, payment_confirmed_by = ?, payment_confirmed_at = ? WHERE id = ?",
    )
    .bind(&new_order_status)
    .bind(&new_payment_status)
    .bind(&confirmed_by)
    .bind(&confirmed_at)
    .bind(&order_id)
    .execute(pool)
    .await;

    // Jika pesanan selesai dan dimiliki Member, hitung dan tambahkan Stamp sesuai aturan Admin & menu ber-stamp
    if previous_status != "completed" && new_order_status == "completed" {
        if let Some(uid) = &ord.user_id {
            let settings = load_store_settings_from_db(pool).await;
            if settings.stamp_enabled {
                let earned_stamps = if settings.stamp_mode == "min_spend" {
                    let step = settings.stamp_value.max(1);
                    (ord.total_amount / step).max(0)
                } else {
                    let stamp_qty_row: (Option<i64>,) = sqlx::query_as(
                        r#"
                        SELECT SUM(oi.quantity)
                        FROM order_items oi
                        LEFT JOIN menus m ON m.id = oi.menu_id
                        WHERE oi.order_id = ? AND COALESCE(m.earns_stamp, 1) = 1
                        "#,
                    )
                    .bind(&order_id)
                    .fetch_one(pool)
                    .await
                    .unwrap_or((Some(0),));

                    stamp_qty_row.0.unwrap_or(0) * settings.stamp_value.max(1)
                };

                if earned_stamps > 0 {
                    let _ = sqlx::query("UPDATE users SET stamps = stamps + ? WHERE id = ?")
                        .bind(earned_stamps)
                        .bind(uid)
                        .execute(pool)
                        .await;
                }
            }
        }
    }

    // Jika pesanan dibatalkan, kembalikan kuota menu harian & aktifkan kembali voucher klaim stamp sekali pakai jika ada
    if previous_status != "cancelled" && new_order_status == "cancelled" {
        let items = sqlx::query_as::<_, OrderItemRecord>(
            "SELECT id, order_id, menu_id, menu_name, quantity, unit_price, unit_cost, item_notes, menu_category FROM order_items WHERE order_id = ?",
        )
        .bind(&order_id)
        .fetch_all(pool)
        .await
        .unwrap_or_default();

        for it in items {
            let _ = sqlx::query(
                "UPDATE menus SET daily_quota = daily_quota + ?, is_available = 1 WHERE id = ?",
            )
            .bind(it.quantity)
            .bind(it.menu_id)
            .execute(pool)
            .await;
        }

        if !ord.voucher_code.trim().is_empty() {
            for code_part in ord.voucher_code.split(',') {
                let code_clean = code_part.trim().to_uppercase();
                if !code_clean.is_empty() {
                    let _ = sqlx::query(
                        "UPDATE vouchers SET is_active = 1 WHERE UPPER(code) = ? AND owner_user_id != '' AND daily_limit <= 1",
                    )
                    .bind(&code_clean)
                    .execute(pool)
                    .await;
                }
            }
        }
    }

    let updated_ord_opt = sqlx::query_as::<_, OrderRecord>(&sql)
        .bind(&order_id)
        .fetch_optional(pool)
        .await
        .unwrap_or(None);

    match updated_ord_opt {
        Some(updated_ord) => {
            let items = sqlx::query_as::<_, OrderItemRecord>(
                "SELECT id, order_id, menu_id, menu_name, quantity, unit_price, unit_cost, item_notes, menu_category FROM order_items WHERE order_id = ? ORDER BY id ASC",
            )
            .bind(&updated_ord.id)
            .fetch_all(pool)
            .await
            .unwrap_or_default();

            let updated_with_items = OrderWithItems {
                order: updated_ord.clone(),
                items,
            };

            app_state.order_notifier.publish(updated_with_items.clone());

            if previous_status != updated_ord.order_status && push_config().is_some() {
                let push_pool = app_state.pool.clone();
                let push_order = updated_ord;
                tokio::spawn(async move {
                    send_customer_status_push_notifications(push_pool, push_order).await;
                });
            }

            (StatusCode::OK, Json(updated_with_items)).into_response()
        }
        None => (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Pesanan tidak ditemukan" })),
        )
            .into_response(),
    }
}