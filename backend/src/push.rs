use crate::{
    models::*,
    utils::{load_store_settings_from_db, now_wib_rfc3339},
};
use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use sad_web_push::{
    ContentEncoding, HyperWebPushClient, SubscriptionInfo, Urgency, VapidSignatureBuilder,
    WebPushClient, WebPushError, WebPushMessageBuilder,
};
use sqlx::SqlitePool;
use std::{env, fs, sync::OnceLock, time::Duration};
use url::Url;

pub(crate) static PUSH_CONFIG: OnceLock<Option<PushConfig>> = OnceLock::new();

pub(crate) fn load_push_config() -> Result<Option<PushConfig>, String> {
    let private_key_path = match env::var("VAPID_PRIVATE_KEY_PATH") {
        Ok(path) if !path.trim().is_empty() => path,
        _ => return Ok(None),
    };
    let subject =
        env::var("VAPID_SUBJECT").map_err(|_| "Variabel VAPID_SUBJECT wajib diisi".to_string())?;
    let parsed_subject = Url::parse(&subject)
        .map_err(|_| "VAPID_SUBJECT harus berupa URI yang valid".to_string())?;
    if parsed_subject.scheme() != "mailto" && parsed_subject.scheme() != "https" {
        return Err("VAPID_SUBJECT harus menggunakan skema mailto atau https".to_string());
    }

    let private_key_pem = fs::read(&private_key_path)
        .map_err(|err| format!("Gagal membaca berkas kunci VAPID: {err}"))?;
    let partial_signature = VapidSignatureBuilder::from_pem_no_sub(private_key_pem.as_slice())
        .map_err(|err| format!("Kunci privat VAPID tidak valid: {err}"))?;
    let public_key = URL_SAFE_NO_PAD.encode(partial_signature.get_public_key());

    Ok(Some(PushConfig {
        public_key,
        private_key_pem,
        subject,
    }))
}

pub(crate) fn push_config() -> Option<&'static PushConfig> {
    PUSH_CONFIG.get().and_then(Option::as_ref)
}

pub(crate) fn is_allowed_push_endpoint(endpoint: &str) -> bool {
    let Ok(url) = Url::parse(endpoint) else {
        return false;
    };
    let Some(host) = url.host_str() else {
        return false;
    };
    let approved_host = host == "fcm.googleapis.com"
        || host == "updates.push.services.mozilla.com"
        || host.ends_with(".push.services.mozilla.com")
        || host == "web.push.apple.com"
        || host.ends_with(".notify.windows.com");

    url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && approved_host
}

pub(crate) async fn get_push_public_key() -> impl IntoResponse {
    match push_config() {
        Some(config) => {
            Json(serde_json::json!({ "public_key": config.public_key })).into_response()
        }
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({ "error": "Web Push belum dikonfigurasi pada server." })),
        )
            .into_response(),
    }
}

pub(crate) async fn subscribe_push(
    State(pool): State<SqlitePool>,
    Json(payload): Json<PushSubscriptionRequest>,
) -> impl IntoResponse {
    if push_config().is_none() {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({ "error": "Web Push belum dikonfigurasi pada server." })),
        )
            .into_response();
    }

    let user_id = payload.user_id.as_deref().unwrap_or("").trim().to_string();
    let order_id = payload.order_id.as_deref().unwrap_or("").trim().to_string();

    if (user_id.is_empty() && order_id.is_empty())
        || payload.endpoint.len() > 4096
        || payload.keys.p256dh.is_empty()
        || payload.keys.p256dh.len() > 256
        || payload.keys.auth.is_empty()
        || payload.keys.auth.len() > 256
        || !is_allowed_push_endpoint(&payload.endpoint)
    {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Data langganan notifikasi tidak valid." })),
        )
            .into_response();
    }

    if !user_id.is_empty() {
        match sqlx::query_scalar::<_, String>("SELECT role FROM users WHERE id = ?")
            .bind(&user_id)
            .fetch_optional(&pool)
            .await
        {
            Ok(Some(role)) => {
                if role != "staff" && role != "admin" && role != "customer" {
                    return (
                        StatusCode::FORBIDDEN,
                        Json(serde_json::json!({ "error": "Peran akun tidak diizinkan untuk notifikasi push." })),
                    )
                        .into_response();
                }
            }
            Ok(None) => {
                return (
                    StatusCode::NOT_FOUND,
                    Json(serde_json::json!({ "error": "Akun tidak ditemukan." })),
                )
                    .into_response();
            }
            Err(err) => {
                eprintln!("Gagal memeriksa akun untuk langganan push: {err}");
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(serde_json::json!({ "error": "Gagal memeriksa akun." })),
                )
                    .into_response();
            }
        }
    } else {
        match sqlx::query_scalar::<_, String>("SELECT id FROM orders WHERE id = ?")
            .bind(&order_id)
            .fetch_optional(&pool)
            .await
        {
            Ok(Some(_)) => {}
            Ok(None) => {
                return (
                    StatusCode::NOT_FOUND,
                    Json(serde_json::json!({ "error": "Pesanan tidak ditemukan." })),
                )
                    .into_response();
            }
            Err(err) => {
                eprintln!("Gagal memeriksa pesanan untuk langganan push: {err}");
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(serde_json::json!({ "error": "Gagal memeriksa pesanan." })),
                )
                    .into_response();
            }
        }
    }

    let endpoint_trimmed = payload.endpoint.trim();
    let existing_sub: Option<(String, String)> =
        sqlx::query_as("SELECT user_id, order_id FROM push_subscriptions WHERE endpoint = ?")
            .bind(endpoint_trimmed)
            .fetch_optional(&pool)
            .await
            .unwrap_or(None);

    let (prev_user_id, prev_order_ids) = existing_sub.unwrap_or_default();
    let merged_user_id = if !user_id.is_empty() {
        user_id
    } else {
        prev_user_id
    };

    let mut order_id_list: Vec<String> = prev_order_ids
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if !order_id.is_empty() {
        order_id_list.retain(|existing| existing != &order_id);
        order_id_list.insert(0, order_id);
        order_id_list.truncate(10);
    }
    let merged_order_id = order_id_list.join(",");

    let result = sqlx::query(
        r#"
        INSERT INTO push_subscriptions (user_id, order_id, endpoint, p256dh, auth, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET
            user_id = excluded.user_id,
            order_id = excluded.order_id,
            p256dh = excluded.p256dh,
            auth = excluded.auth,
            created_at = excluded.created_at
        "#,
    )
    .bind(&merged_user_id)
    .bind(&merged_order_id)
    .bind(endpoint_trimmed)
    .bind(payload.keys.p256dh.trim())
    .bind(payload.keys.auth.trim())
    .bind(now_wib_rfc3339())
    .execute(&pool)
    .await;

    match result {
        Ok(_) => (
            StatusCode::OK,
            Json(serde_json::json!({ "subscribed": true })),
        )
            .into_response(),
        Err(err) => {
            eprintln!("Gagal menyimpan langganan Web Push: {err}");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": "Gagal menyimpan langganan notifikasi." })),
            )
                .into_response()
        }
    }
}

pub(crate) async fn send_web_push_message(
    config: &PushConfig,
    client: &HyperWebPushClient,
    pool: &SqlitePool,
    endpoint: &str,
    p256dh: String,
    auth: String,
    payload: &OrderPushPayload,
) {
    let subscription = SubscriptionInfo::new(endpoint.to_string(), p256dh, auth);
    let mut signature =
        match VapidSignatureBuilder::from_pem(config.private_key_pem.as_slice(), &subscription) {
            Ok(signature) => signature,
            Err(err) => {
                eprintln!("Gagal membuat tanda tangan Web Push: {err}");
                return;
            }
        };
    signature.add_claim("sub", config.subject.as_str());

    let payload_bytes = match serde_json::to_vec(payload) {
        Ok(bytes) => bytes,
        Err(err) => {
            eprintln!("Gagal menyiapkan isi notifikasi Web Push: {err}");
            return;
        }
    };

    let mut message = WebPushMessageBuilder::new(&subscription);
    message.set_ttl(300);
    message.set_urgency(Urgency::High);
    message.set_payload(ContentEncoding::Aes128Gcm, &payload_bytes);

    let message = match signature.build() {
        Ok(signature) => {
            message.set_vapid_signature(signature);
            match message.build() {
                Ok(message) => message,
                Err(err) => {
                    eprintln!("Gagal membangun notifikasi Web Push: {err}");
                    return;
                }
            }
        }
        Err(err) => {
            eprintln!("Gagal menandatangani notifikasi Web Push: {err}");
            return;
        }
    };

    if let Err(err) = client.send(message).await {
        eprintln!("Pengiriman Web Push gagal: {}", err.short_description());
        if matches!(
            &err,
            WebPushError::EndpointNotValid(_) | WebPushError::EndpointNotFound(_)
        ) {
            if let Err(db_err) = sqlx::query("DELETE FROM push_subscriptions WHERE endpoint = ?")
                .bind(endpoint)
                .execute(pool)
                .await
            {
                eprintln!("Gagal menghapus langganan Web Push kedaluwarsa: {db_err}");
            }
        }
    }
}

fn resolve_notification_icon(settings: &StoreSettings) -> String {
    if !settings.notif_icon_url.trim().is_empty() {
        settings.notif_icon_url.trim().to_string()
    } else if !settings.app_icon_url.trim().is_empty() {
        settings.app_icon_url.trim().to_string()
    } else {
        settings.header_logo_url.trim().to_string()
    }
}

pub(crate) async fn send_order_push_notifications(pool: SqlitePool, order: OrderRecord) {
    let Some(config) = push_config().cloned() else {
        return;
    };

    let subscriptions = match sqlx::query_as::<_, PushSubscriptionRecord>(
        r#"
        SELECT ps.endpoint, ps.p256dh, ps.auth, u.role
        FROM push_subscriptions ps
        JOIN users u ON u.id = ps.user_id
        WHERE u.role IN ('staff', 'admin')
        "#,
    )
    .fetch_all(&pool)
    .await
    {
        Ok(subscriptions) => subscriptions,
        Err(err) => {
            eprintln!("Gagal memuat langganan Web Push untuk pesanan baru: {err}");
            return;
        }
    };

    if subscriptions.is_empty() {
        return;
    }

    let settings = load_store_settings_from_db(&pool).await;
    let icon_url = resolve_notification_icon(&settings);

    let client = match HyperWebPushClient::with_timeout(Duration::from_secs(8)) {
        Ok(client) => client,
        Err(err) => {
            eprintln!("Gagal menyiapkan klien Web Push: {err}");
            return;
        }
    };

    for record in subscriptions {
        let payload = OrderPushPayload {
            title: format!("Pesanan Baru #{}", order.queue_number),
            body: format!(
                "Pesanan baru dari {} ({}). Ketuk untuk melihat detail.",
                order.customer_name, order.delivery_location
            ),
            url: if record.role == "admin" {
                "/admin".to_string()
            } else {
                "/dapur".to_string()
            },
            tag: format!("hanin-order-{}", order.id),
            icon: icon_url.clone(),
            badge: icon_url.clone(),
        };

        send_web_push_message(
            &config,
            &client,
            &pool,
            &record.endpoint,
            record.p256dh,
            record.auth,
            &payload,
        )
        .await;
    }
}

pub(crate) async fn send_customer_status_push_notifications(pool: SqlitePool, order: OrderRecord) {
    let Some(config) = push_config().cloned() else {
        return;
    };

    let settings = load_store_settings_from_db(&pool).await;
    let store_label = if settings.store_name.trim().is_empty() {
        "Hanin Cooking"
    } else {
        settings.store_name.trim()
    };
    let icon_url = resolve_notification_icon(&settings);

    let (title, body) = match order.order_status.as_str() {
        "cooking" => (
            format!("Pesanan #{} Sedang Dimasak", order.queue_number),
            format!(
                "Halo {}, pesanan Anda mulai dimasak oleh dapur {}. Mohon ditunggu ya!",
                order.customer_name, store_label
            ),
        ),
        "delivering" => {
            if order.order_mode == "pickup" {
                (
                    format!("Pesanan #{} Siap Diambil", order.queue_number),
                    format!(
                        "Halo {}, pesanan Anda sudah matang dan siap diambil di {}.",
                        order.customer_name, store_label
                    ),
                )
            } else {
                (
                    format!("Pesanan #{} Sedang Diantar", order.queue_number),
                    format!(
                        "Halo {}, pesanan Anda sudah selesai dimasak dan sedang diantar ke {}.",
                        order.customer_name, order.delivery_location
                    ),
                )
            }
        }
        "completed" => (
            format!("Pesanan #{} Selesai", order.queue_number),
            format!(
                "Terima kasih {}, pesanan Anda telah selesai. Selamat menikmati hidangan {}!",
                order.customer_name, store_label
            ),
        ),
        "cancelled" => (
            format!("Pesanan #{} Dibatalkan", order.queue_number),
            format!(
                "Halo {}, mohon maaf pesanan #{} Anda telah dibatalkan.",
                order.customer_name, order.queue_number
            ),
        ),
        _ => return,
    };

    let user_id_filter = order.user_id.as_deref().unwrap_or("");
    let subscriptions = match sqlx::query_as::<_, CustomerPushSubscriptionRecord>(
        r#"
        SELECT DISTINCT endpoint, p256dh, auth
        FROM push_subscriptions
        WHERE (? != '' AND user_id = ?)
           OR (order_id != '' AND instr(',' || order_id || ',', ',' || ? || ',') > 0)
        "#,
    )
    .bind(user_id_filter)
    .bind(user_id_filter)
    .bind(&order.id)
    .fetch_all(&pool)
    .await
    {
        Ok(subscriptions) => subscriptions,
        Err(err) => {
            eprintln!("Gagal memuat langganan Web Push pelanggan: {err}");
            return;
        }
    };

    if subscriptions.is_empty() {
        return;
    }

    let client = match HyperWebPushClient::with_timeout(Duration::from_secs(8)) {
        Ok(client) => client,
        Err(err) => {
            eprintln!("Gagal menyiapkan klien Web Push pelanggan: {err}");
            return;
        }
    };

    let payload = OrderPushPayload {
        title,
        body,
        url: "/?tab=history".to_string(),
        tag: format!("hanin-customer-order-{}-{}", order.id, order.order_status),
        icon: icon_url.clone(),
        badge: icon_url,
    };

    for record in subscriptions {
        send_web_push_message(
            &config,
            &client,
            &pool,
            &record.endpoint,
            record.p256dh,
            record.auth,
            &payload,
        )
        .await;
    }
}

#[cfg(test)]
mod tests {
    use super::is_allowed_push_endpoint;

    #[test]
    fn accepts_known_secure_push_service_endpoints() {
        assert!(is_allowed_push_endpoint(
            "https://fcm.googleapis.com/fcm/send/example-token"
        ));
        assert!(is_allowed_push_endpoint(
            "https://updates.push.services.mozilla.com/wpush/v2/example-token"
        ));
        assert!(is_allowed_push_endpoint(
            "https://web.push.apple.com/example-token"
        ));
    }

    #[test]
    fn rejects_untrusted_or_insecure_push_endpoints() {
        assert!(!is_allowed_push_endpoint(
            "http://fcm.googleapis.com/fcm/send/example-token"
        ));
        assert!(!is_allowed_push_endpoint(
            "https://fcm.googleapis.com.attacker.invalid/example-token"
        ));
        assert!(!is_allowed_push_endpoint(
            "https://127.0.0.1:3000/api/health"
        ));
        assert!(!is_allowed_push_endpoint(
            "https://fcm.googleapis.com:8443/fcm/send/example-token"
        ));
    }
}
