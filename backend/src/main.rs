mod auth;
mod db;
mod handlers_admin;
mod handlers_public;
mod models;
mod payments;
mod push;
mod utils;

use auth::{logout_session, require_admin, require_staff_or_admin};
use axum::{
    extract::DefaultBodyLimit,
    middleware,
    routing::{delete, get, get_service, post, put},
    Router,
};
use db::init_database;
use handlers_admin::*;
use handlers_public::*;
use models::{AppState, OrderBroadcaster};
use payments::*;
use push::{get_push_public_key, load_push_config, subscribe_push, PUSH_CONFIG};
use sqlx::sqlite::SqlitePoolOptions;
use std::{fs, sync::Arc};
use tower_http::{
    cors::CorsLayer,
    services::{ServeDir, ServeFile},
};

#[tokio::main]
async fn main() {
    let _ = fs::create_dir_all("../web/uploads");
    let _ = fs::create_dir_all(payments::PROOF_DIR);

    let push_config = match load_push_config() {
        Ok(Some(config)) => {
            println!("Konfigurasi Web Push aktif.");
            Some(config)
        }
        Ok(None) => {
            println!("Web Push tidak aktif: konfigurasi VAPID belum tersedia.");
            None
        }
        Err(err) => {
            eprintln!("Web Push tidak aktif karena konfigurasi VAPID bermasalah: {err}");
            None
        }
    };
    if PUSH_CONFIG.set(push_config).is_err() {
        eprintln!("Konfigurasi Web Push hanya dapat dimuat satu kali.");
    }

    let database_url = "sqlite:hanin_cooking.db?mode=rwc";
    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect(database_url)
        .await
        .expect("Gagal terhubung ke database SQLite");

    init_database(&pool).await;

    let app_state = AppState {
        pool,
        order_notifier: Arc::new(OrderBroadcaster::new()),
    };

    let admin_routes = Router::new()
        .route("/api/admin/store", put(update_store_status))
        .route("/api/admin/upload", post(upload_asset))
        .route("/api/admin/upload/delete", post(delete_uploaded_asset))
        .route("/api/admin/menus", post(create_menu))
        .route("/api/admin/menus/reorder", put(reorder_menus))
        .route("/api/admin/menus/:id", put(update_menu).delete(delete_menu))
        .route(
            "/api/admin/vouchers",
            get(list_vouchers).post(create_voucher),
        )
        .route(
            "/api/admin/vouchers/:id",
            put(update_voucher).delete(delete_voucher),
        )
        .route("/api/admin/orders", delete(delete_all_orders))
        .route("/api/admin/orders/:id", delete(delete_single_order))
        .route("/api/admin/customers", get(list_customers_for_admin))
        .route(
            "/api/admin/customers/:id",
            put(admin_update_customer).delete(admin_delete_customer),
        )
        .route("/api/admin/staff", get(list_staff).post(create_staff))
        .route("/api/admin/staff/:id", delete(delete_staff))
        .route("/api/admin/finance", get(get_finance_summary))
        .route(
            "/api/admin/payment-proofs",
            get(list_payment_proofs).delete(delete_all_payment_proofs),
        )
        .route(
            "/api/admin/payment-proofs/:order_id",
            delete(delete_payment_proof),
        )
        .route_layer(middleware::from_fn_with_state(
            app_state.clone(),
            require_admin,
        ));

    let order_status_routes = Router::new()
        .route("/api/orders/:id/status", put(update_order_status))
        .route_layer(middleware::from_fn_with_state(
            app_state.clone(),
            require_staff_or_admin,
        ));

    let app = Router::new()
        // Halaman utama & manifest dinamis (Open Graph preview WhatsApp, ikon PWA, judul toko)
        .route("/", get(serve_dynamic_index))
        .route("/index.html", get(serve_dynamic_index))
        .route("/manifest.webmanifest", get(serve_dynamic_manifest))
        // Endpoint umum dan status toko
        .route("/api/health", get(health_check))
        .route("/api/store", get(get_store_status))
        .route("/api/menus", get(get_all_menus))
        .route("/api/vouchers/auto", get(list_auto_vouchers))
        .route("/api/vouchers/validate", post(validate_voucher))
        .route("/api/push/vapid-public-key", get(get_push_public_key))
        .route("/api/push/subscribe", post(subscribe_push))
        // Endpoint autentikasi, profil, dan klaim stamp pengguna
        .route("/api/auth/register", post(register_customer))
        .route("/api/auth/login", post(login_user))
        .route("/api/auth/logout", post(logout_session))
        .route(
            "/api/users/:id",
            get(get_user_profile).put(update_user_profile),
        )
        .route("/api/users/:id/claim-stamp", post(claim_stamp_voucher))
        // Endpoint transaksi pesanan, stream real-time, dan antrean dapur
        .route("/api/orders", get(list_orders).post(create_order))
        .route("/api/orders/events", get(wait_order_events))
        .route("/api/orders/:id", get(get_order_detail))
        .route(
            "/api/orders/:id/payment-proof",
            get(get_payment_proof).post(upload_payment_proof),
        )
        .merge(order_status_routes)
        .merge(admin_routes)
        // Aset statis frontend & fallback routing SPA (/dapur, /admin)
        .nest_service("/css", ServeDir::new("../web/css"))
        .nest_service("/js", ServeDir::new("../web/js"))
        .nest_service("/uploads", ServeDir::new("../web/uploads"))
        .route("/sw.js", get_service(ServeFile::new("../web/sw.js")))
        .fallback(serve_dynamic_index)
        .layer(DefaultBodyLimit::max(15 * 1024 * 1024))
        .layer(CorsLayer::permissive())
        .with_state(app_state);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000")
        .await
        .expect("Gagal mengikat port 3000");

    println!("Server Hanin Cooking (API + PWA) aktif pada http://0.0.0.0:3000");

    axum::serve(listener, app)
        .await
        .expect("Terjadi kesalahan saat menjalankan server Axum");
}