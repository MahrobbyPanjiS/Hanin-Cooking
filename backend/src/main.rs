use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{delete, get, post, put},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::{sqlite::SqlitePoolOptions, FromRow, SqlitePool};
use tower_http::{
    cors::CorsLayer,
    services::{ServeDir, ServeFile},
};

/// Struktur data untuk representasi item menu dari tabel SQLite
#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
struct MenuItem {
    id: i64,
    name: String,
    category: String,
    description: String,
    price: i64,
    cost_price: i64,
    image_url: String,
    is_available: bool,
    daily_quota: i64,
}

/// Struktur data pengguna untuk Admin, Karyawan (Staff), dan Pelanggan (Customer)
#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
struct UserAccount {
    id: String,
    name: String,
    phone: String,
    role: String,
    default_address: String,
    stamps: i64,
    created_at: String,
}

/// Struktur data pesanan utama
#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
struct OrderRecord {
    id: String,
    queue_number: i64,
    user_id: Option<String>,
    customer_name: String,
    customer_phone: String,
    delivery_location: String,
    order_mode: String,
    payment_method: String,
    payment_status: String,
    order_status: String,
    total_amount: i64,
    total_cost: i64,
    notes: String,
    created_at: String,
}

/// Struktur rincian item dalam satu pesanan
#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
struct OrderItemRecord {
    id: i64,
    order_id: String,
    menu_id: i64,
    menu_name: String,
    quantity: i64,
    unit_price: i64,
    unit_cost: i64,
    item_notes: String,
}

/// Gabungan data pesanan beserta daftar itemnya untuk dikirim ke frontend
#[derive(Debug, Serialize, Deserialize)]
struct OrderWithItems {
    #[serde(flatten)]
    order: OrderRecord,
    items: Vec<OrderItemRecord>,
}

/// Struktur status operasional toko
#[derive(Debug, Serialize, Deserialize)]
struct StoreStatus {
    is_open: bool,
    announcement: String,
}

#[derive(Serialize)]
struct HealthResponse {
    status: String,
    store_name: String,
    message: String,
}

#[derive(Deserialize)]
struct RegisterRequest {
    name: String,
    phone: String,
    pin: String,
    default_address: Option<String>,
}

#[derive(Deserialize)]
struct LoginRequest {
    phone: String,
    pin: String,
}

#[derive(Deserialize)]
struct UpdateProfileRequest {
    name: String,
    default_address: String,
    pin: Option<String>,
}

#[derive(Deserialize)]
struct CreateOrderItemInput {
    menu_id: i64,
    quantity: i64,
    item_notes: Option<String>,
}

#[derive(Deserialize)]
struct CreateOrderRequest {
    user_id: Option<String>,
    customer_name: String,
    customer_phone: Option<String>,
    delivery_location: String,
    order_mode: Option<String>,
    payment_method: Option<String>,
    notes: Option<String>,
    items: Vec<CreateOrderItemInput>,
}

#[derive(Deserialize)]
struct OrdersQuery {
    user_id: Option<String>,
    ids: Option<String>,
    active_only: Option<bool>,
}

#[derive(Deserialize)]
struct UpdateOrderStatusRequest {
    order_status: Option<String>,
    payment_status: Option<String>,
}

#[derive(Deserialize)]
struct UpdateStoreRequest {
    is_open: bool,
    announcement: String,
}

#[derive(Deserialize)]
struct UpsertMenuRequest {
    name: String,
    category: String,
    description: String,
    price: i64,
    cost_price: i64,
    image_url: Option<String>,
    is_available: bool,
    daily_quota: i64,
}

#[derive(Deserialize)]
struct CreateStaffRequest {
    name: String,
    phone: String,
    pin: String,
}

#[derive(Serialize)]
struct FinanceSummary {
    total_orders: i64,
    completed_orders: i64,
    gross_revenue: i64,
    total_cost: i64,
    net_profit: i64,
}

#[tokio::main]
async fn main() {
    let database_url = "sqlite:hanin_cooking.db?mode=rwc";
    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect(database_url)
        .await
        .expect("Gagal terhubung ke database SQLite");

    init_database(&pool).await;

    // Melayani file frontend PWA dari folder ../web sekaligus fallback ke index.html untuk routing SPA (/dapur, /admin)
    let static_service = ServeDir::new("../web").fallback(ServeFile::new("../web/index.html"));

    let app = Router::new()
        // Endpoint umum dan status toko
        .route("/api/health", get(health_check))
        .route("/api/store", get(get_store_status))
        .route("/api/menus", get(get_all_menus))
        // Endpoint autentikasi dan profil pengguna
        .route("/api/auth/register", post(register_customer))
        .route("/api/auth/login", post(login_user))
        .route(
            "/api/users/:id",
            get(get_user_profile).put(update_user_profile),
        )
        // Endpoint transaksi pesanan dan antrean dapur
        .route("/api/orders", get(list_orders).post(create_order))
        .route("/api/orders/:id", get(get_order_detail))
        .route("/api/orders/:id/status", put(update_order_status))
        // Endpoint khusus Admin (Owner)
        .route("/api/admin/store", put(update_store_status))
        .route("/api/admin/menus", post(create_menu))
        .route("/api/admin/menus/:id", put(update_menu).delete(delete_menu))
        .route("/api/admin/staff", get(list_staff).post(create_staff))
        .route("/api/admin/staff/:id", delete(delete_staff))
        .route("/api/admin/finance", get(get_finance_summary))
        .fallback_service(static_service)
        .layer(CorsLayer::permissive())
        .with_state(pool);

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000")
        .await
        .expect("Gagal mengikat port 3000");

    println!("Server Hanin Cooking (API + PWA) aktif pada http://0.0.0.0:3000");

    axum::serve(listener, app)
        .await
        .expect("Terjadi kesalahan saat menjalankan server Axum");
}

/// Inisialisasi seluruh tabel SQLite, migrasi kolom tambahan, dan data awal
async fn init_database(pool: &SqlitePool) {
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS store_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel store_settings");

    sqlx::query(
        "INSERT OR IGNORE INTO store_settings (key, value) VALUES ('is_open', 'true'), ('announcement', 'Buka setiap hari mulai pukul 07.00 WIB. Pesan sekarang sebelum kuota habis!')",
    )
    .execute(pool)
    .await
    .expect("Gagal mengisi pengaturan toko awal");

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            phone TEXT UNIQUE NOT NULL,
            pin TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'customer',
            default_address TEXT NOT NULL DEFAULT '',
            stamps INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel users");

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS menus (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            price INTEGER NOT NULL,
            cost_price INTEGER NOT NULL DEFAULT 0,
            image_url TEXT NOT NULL DEFAULT '',
            is_available BOOLEAN NOT NULL DEFAULT 1,
            daily_quota INTEGER NOT NULL DEFAULT 50
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel menus");

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS orders (
            id TEXT PRIMARY KEY,
            queue_number INTEGER NOT NULL,
            user_id TEXT,
            customer_name TEXT NOT NULL,
            customer_phone TEXT NOT NULL DEFAULT '',
            delivery_location TEXT NOT NULL,
            order_mode TEXT NOT NULL DEFAULT 'delivery',
            payment_method TEXT NOT NULL DEFAULT 'cash',
            payment_status TEXT NOT NULL DEFAULT 'unpaid',
            order_status TEXT NOT NULL DEFAULT 'queued',
            total_amount INTEGER NOT NULL,
            total_cost INTEGER NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel orders");

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS order_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id TEXT NOT NULL,
            menu_id INTEGER NOT NULL,
            menu_name TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            unit_price INTEGER NOT NULL,
            unit_cost INTEGER NOT NULL DEFAULT 0,
            item_notes TEXT NOT NULL DEFAULT '',
            FOREIGN KEY (order_id) REFERENCES orders(id)
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel order_items");

    // Migrasi aman jika database sudah dibuat pada tahap sebelumnya
    let _ = sqlx::query("ALTER TABLE orders ADD COLUMN customer_phone TEXT NOT NULL DEFAULT ''")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE orders ADD COLUMN total_cost INTEGER NOT NULL DEFAULT 0")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE order_items ADD COLUMN unit_cost INTEGER NOT NULL DEFAULT 0")
        .execute(pool)
        .await;

    // Seed akun Admin bawaan
    let admin_exists: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users WHERE role = 'admin'")
        .fetch_one(pool)
        .await
        .unwrap_or((0,));

    if admin_exists.0 == 0 {
        let admin_id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO users (id, name, phone, pin, role, default_address, stamps, created_at) VALUES (?, ?, ?, ?, ?, '', 0, ?)",
        )
        .bind(admin_id)
        .bind("Owner Hanin Cooking")
        .bind("089669459011")
        .bind("123456")
        .bind("admin")
        .bind(now)
        .execute(pool)
        .await
        .expect("Gagal membuat akun admin bawaan");
    }

    // Seed akun Karyawan (Dapur) contoh untuk pengujian
    let staff_exists: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users WHERE role = 'staff'")
        .fetch_one(pool)
        .await
        .unwrap_or((0,));

    if staff_exists.0 == 0 {
        let staff_id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO users (id, name, phone, pin, role, default_address, stamps, created_at) VALUES (?, ?, ?, ?, ?, '', 0, ?)",
        )
        .bind(staff_id)
        .bind("Tim Dapur Hanin")
        .bind("081111111111")
        .bind("123456")
        .bind("staff")
        .bind(now)
        .execute(pool)
        .await
        .expect("Gagal membuat akun staf dapur bawaan");
    }

    // Seed daftar menu awal jika kosong
    let menu_count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM menus")
        .fetch_one(pool)
        .await
        .unwrap_or((0,));

    if menu_count.0 == 0 {
        let initial_menus = vec![
            (
                "Nasi Daun Jeruk Ayam Filet Crispy",
                "Paket Nasi",
                "Nasi daun jeruk gurih wangi dengan ayam filet crispy renyah dan sambal khas.",
                15000,
                8500,
                "",
                30,
            ),
            (
                "Nasi Daun Jeruk Daging Teriyaki",
                "Paket Nasi",
                "Nasi daun jeruk hangat dipadukan irisan daging sapi saus teriyaki manis gurih.",
                18000,
                11000,
                "",
                20,
            ),
            (
                "Nasi Daun Jeruk Tuna Filet Crispy",
                "Paket Nasi",
                "Nasi daun jeruk dengan potongan ikan tuna filet goreng tepung crispy.",
                16000,
                9500,
                "",
                20,
            ),
            (
                "Nasi Daun Jeruk Oseng Jamur Tiram",
                "Paket Nasi",
                "Nasi daun jeruk dengan tumis jamur tiram pedas gurih.",
                12000,
                6000,
                "",
                25,
            ),
            (
                "Siomay Ayam (Isi 3)",
                "Lauk & Extra",
                "Siomay ayam kukus lembut cocok untuk pendamping makan siang.",
                5000,
                2500,
                "",
                40,
            ),
            (
                "Ekstra Sambal Hanin",
                "Lauk & Extra",
                "Tambahan porsi sambal racikan pedas nampol.",
                2000,
                800,
                "",
                50,
            ),
        ];

        for (name, category, desc, price, cost, img, quota) in initial_menus {
            sqlx::query(
                "INSERT INTO menus (name, category, description, price, cost_price, image_url, is_available, daily_quota) VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
            )
            .bind(name)
            .bind(category)
            .bind(desc)
            .bind(price)
            .bind(cost)
            .bind(img)
            .bind(quota)
            .execute(pool)
            .await
            .expect("Gagal mengisi data menu bawaan");
        }
    }
}

async fn health_check() -> impl IntoResponse {
    Json(HealthResponse {
        status: "ok".to_string(),
        store_name: "Hanin Cooking".to_string(),
        message: "Backend Rust Axum dan SQLite aktif".to_string(),
    })
}

async fn get_store_status(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let is_open_row: Option<(String,)> =
        sqlx::query_as("SELECT value FROM store_settings WHERE key = 'is_open'")
            .fetch_optional(&pool)
            .await
            .unwrap_or(None);

    let ann_row: Option<(String,)> =
        sqlx::query_as("SELECT value FROM store_settings WHERE key = 'announcement'")
            .fetch_optional(&pool)
            .await
            .unwrap_or(None);

    let is_open = is_open_row.map(|r| r.0 == "true").unwrap_or(true);
    let announcement = ann_row.map(|r| r.0).unwrap_or_default();

    Json(StoreStatus {
        is_open,
        announcement,
    })
}

async fn get_all_menus(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let result = sqlx::query_as::<_, MenuItem>(
        "SELECT id, name, category, description, price, cost_price, image_url, is_available, daily_quota FROM menus ORDER BY id ASC",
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

async fn register_customer(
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
    let created_at = chrono::Utc::now().to_rfc3339();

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
            let user = UserAccount {
                id,
                name,
                phone,
                role: "customer".to_string(),
                default_address,
                stamps: 0,
                created_at,
            };
            (StatusCode::CREATED, Json(user)).into_response()
        }
        Err(_) => (
            StatusCode::CONFLICT,
            Json(serde_json::json!({ "error": "Nomor telepon sudah terdaftar. Silakan langsung masuk." })),
        )
            .into_response(),
    }
}

async fn login_user(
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
        Ok(Some(user)) => (StatusCode::OK, Json(user)).into_response(),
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

async fn get_user_profile(
    State(pool): State<SqlitePool>,
    Path(user_id): Path<String>,
) -> impl IntoResponse {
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

async fn update_user_profile(
    State(pool): State<SqlitePool>,
    Path(user_id): Path<String>,
    Json(payload): Json<UpdateProfileRequest>,
) -> impl IntoResponse {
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
        }
    } else {
        let _ = sqlx::query("UPDATE users SET name = ?, default_address = ? WHERE id = ?")
            .bind(&name)
            .bind(&address)
            .bind(&user_id)
            .execute(&pool)
            .await;
    }

    get_user_profile(State(pool), Path(user_id))
        .await
        .into_response()
}

async fn create_order(
    State(pool): State<SqlitePool>,
    Json(payload): Json<CreateOrderRequest>,
) -> impl IntoResponse {
    let is_open_row: Option<(String,)> =
        sqlx::query_as("SELECT value FROM store_settings WHERE key = 'is_open'")
            .fetch_optional(&pool)
            .await
            .unwrap_or(None);

    let is_open = is_open_row.map(|r| r.0 == "true").unwrap_or(true);
    if !is_open {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Maaf, Hanin Cooking sedang tutup sementara." })),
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
            Json(serde_json::json!({ "error": "Nama pemesan dan titik antar/ambil wajib diisi" })),
        )
            .into_response();
    }

    let mut validated_items: Vec<(MenuItem, i64, String)> = Vec::new();
    let mut total_amount: i64 = 0;
    let mut total_cost: i64 = 0;

    for item in &payload.items {
        if item.quantity <= 0 {
            continue;
        }

        let menu_opt = sqlx::query_as::<_, MenuItem>(
            "SELECT id, name, category, description, price, cost_price, image_url, is_available, daily_quota FROM menus WHERE id = ?",
        )
        .bind(item.menu_id)
        .fetch_optional(&pool)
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

        if !menu.is_available || menu.daily_quota < item.quantity {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "error": format!("Stok/kuota untuk '{}' tidak mencukupi (sisa {})", menu.name, menu.daily_quota)
                })),
            )
                .into_response();
        }

        total_amount += menu.price * item.quantity;
        total_cost += menu.cost_price * item.quantity;
        validated_items.push((
            menu,
            item.quantity,
            item.item_notes.clone().unwrap_or_default(),
        ));
    }

    if validated_items.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Tidak ada item valid di dalam pesanan" })),
        )
            .into_response();
    }

    let now_utc = chrono::Utc::now();
    let today_prefix = now_utc.format("%Y-%m-%d").to_string();
    let max_queue: (Option<i64>,) =
        sqlx::query_as("SELECT MAX(queue_number) FROM orders WHERE created_at LIKE ?")
            .bind(format!("{}%", today_prefix))
            .fetch_one(&pool)
            .await
            .unwrap_or((None,));

    let queue_number = max_queue.0.unwrap_or(0) + 1;
    let order_id = uuid::Uuid::new_v4().to_string();
    let created_at = now_utc.to_rfc3339();
    let order_mode = payload.order_mode.unwrap_or_else(|| "delivery".to_string());
    let payment_method = payload.payment_method.unwrap_or_else(|| "cash".to_string());
    let customer_phone = payload.customer_phone.unwrap_or_default();
    let notes = payload.notes.unwrap_or_default();

    let insert_order = sqlx::query(
        r#"
        INSERT INTO orders (
            id, queue_number, user_id, customer_name, customer_phone,
            delivery_location, order_mode, payment_method, payment_status,
            order_status, total_amount, total_cost, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', 'queued', ?, ?, ?, ?)
        "#,
    )
    .bind(&order_id)
    .bind(queue_number)
    .bind(&payload.user_id)
    .bind(payload.customer_name.trim())
    .bind(customer_phone.trim())
    .bind(payload.delivery_location.trim())
    .bind(&order_mode)
    .bind(&payment_method)
    .bind(total_amount)
    .bind(total_cost)
    .bind(notes.trim())
    .bind(&created_at)
    .execute(&pool)
    .await;

    if let Err(err) = insert_order {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response();
    }

    let mut saved_items: Vec<OrderItemRecord> = Vec::new();
    for (menu, qty, item_note) in validated_items {
        let res = sqlx::query(
            "INSERT INTO order_items (order_id, menu_id, menu_name, quantity, unit_price, unit_cost, item_notes) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&order_id)
        .bind(menu.id)
        .bind(&menu.name)
        .bind(qty)
        .bind(menu.price)
        .bind(menu.cost_price)
        .bind(&item_note)
        .execute(&pool)
        .await;

        let inserted_id = res.map(|r| r.last_insert_rowid()).unwrap_or(0);

        let _ = sqlx::query(
            "UPDATE menus SET daily_quota = daily_quota - ?, is_available = CASE WHEN (daily_quota - ?) <= 0 THEN 0 ELSE is_available END WHERE id = ?",
        )
        .bind(qty)
        .bind(qty)
        .bind(menu.id)
        .execute(&pool)
        .await;

        saved_items.push(OrderItemRecord {
            id: inserted_id,
            order_id: order_id.clone(),
            menu_id: menu.id,
            menu_name: menu.name,
            quantity: qty,
            unit_price: menu.price,
            unit_cost: menu.cost_price,
            item_notes: item_note,
        });
    }

    let order_record = OrderRecord {
        id: order_id,
        queue_number,
        user_id: payload.user_id,
        customer_name: payload.customer_name.trim().to_string(),
        customer_phone: customer_phone.trim().to_string(),
        delivery_location: payload.delivery_location.trim().to_string(),
        order_mode,
        payment_method,
        payment_status: "unpaid".to_string(),
        order_status: "queued".to_string(),
        total_amount,
        total_cost,
        notes: notes.trim().to_string(),
        created_at,
    };

    (
        StatusCode::CREATED,
        Json(OrderWithItems {
            order: order_record,
            items: saved_items,
        }),
    )
        .into_response()
}

async fn list_orders(
    State(pool): State<SqlitePool>,
    Query(params): Query<OrdersQuery>,
) -> impl IntoResponse {
    let orders: Vec<OrderRecord> = if let Some(uid) = params.user_id {
        sqlx::query_as::<_, OrderRecord>(
            "SELECT id, queue_number, user_id, customer_name, customer_phone, delivery_location, order_mode, payment_method, payment_status, order_status, total_amount, total_cost, notes, created_at FROM orders WHERE user_id = ? ORDER BY created_at DESC",
        )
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
            for oid in id_list {
                if let Ok(Some(ord)) = sqlx::query_as::<_, OrderRecord>(
                    "SELECT id, queue_number, user_id, customer_name, customer_phone, delivery_location, order_mode, payment_method, payment_status, order_status, total_amount, total_cost, notes, created_at FROM orders WHERE id = ?",
                )
                .bind(oid)
                .fetch_optional(&pool)
                .await
                {
                    collected.push(ord);
                }
            }
            collected.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            collected
        }
    } else if params.active_only.unwrap_or(false) {
        sqlx::query_as::<_, OrderRecord>(
            "SELECT id, queue_number, user_id, customer_name, customer_phone, delivery_location, order_mode, payment_method, payment_status, order_status, total_amount, total_cost, notes, created_at FROM orders WHERE order_status IN ('queued', 'cooking', 'delivering') ORDER BY queue_number ASC",
        )
        .fetch_all(&pool)
        .await
        .unwrap_or_default()
    } else {
        sqlx::query_as::<_, OrderRecord>(
            "SELECT id, queue_number, user_id, customer_name, customer_phone, delivery_location, order_mode, payment_method, payment_status, order_status, total_amount, total_cost, notes, created_at FROM orders ORDER BY created_at DESC LIMIT 100",
        )
        .fetch_all(&pool)
        .await
        .unwrap_or_default()
    };

    let mut result: Vec<OrderWithItems> = Vec::new();
    for ord in orders {
        let items = sqlx::query_as::<_, OrderItemRecord>(
            "SELECT id, order_id, menu_id, menu_name, quantity, unit_price, unit_cost, item_notes FROM order_items WHERE order_id = ? ORDER BY id ASC",
        )
        .bind(&ord.id)
        .fetch_all(&pool)
        .await
        .unwrap_or_default();

        result.push(OrderWithItems { order: ord, items });
    }

    (StatusCode::OK, Json(result)).into_response()
}

async fn get_order_detail(
    State(pool): State<SqlitePool>,
    Path(order_id): Path<String>,
) -> impl IntoResponse {
    let ord_opt = sqlx::query_as::<_, OrderRecord>(
        "SELECT id, queue_number, user_id, customer_name, customer_phone, delivery_location, order_mode, payment_method, payment_status, order_status, total_amount, total_cost, notes, created_at FROM orders WHERE id = ?",
    )
    .bind(&order_id)
    .fetch_optional(&pool)
    .await
    .unwrap_or(None);

    match ord_opt {
        Some(ord) => {
            let items = sqlx::query_as::<_, OrderItemRecord>(
                "SELECT id, order_id, menu_id, menu_name, quantity, unit_price, unit_cost, item_notes FROM order_items WHERE order_id = ? ORDER BY id ASC",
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

async fn update_order_status(
    State(pool): State<SqlitePool>,
    Path(order_id): Path<String>,
    Json(payload): Json<UpdateOrderStatusRequest>,
) -> impl IntoResponse {
    let existing = sqlx::query_as::<_, OrderRecord>(
        "SELECT id, queue_number, user_id, customer_name, customer_phone, delivery_location, order_mode, payment_method, payment_status, order_status, total_amount, total_cost, notes, created_at FROM orders WHERE id = ?",
    )
    .bind(&order_id)
    .fetch_optional(&pool)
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

    let new_order_status = payload
        .order_status
        .unwrap_or_else(|| ord.order_status.clone());
    let new_payment_status = payload
        .payment_status
        .unwrap_or_else(|| ord.payment_status.clone());

    let _ = sqlx::query("UPDATE orders SET order_status = ?, payment_status = ? WHERE id = ?")
        .bind(&new_order_status)
        .bind(&new_payment_status)
        .bind(&order_id)
        .execute(&pool)
        .await;

    // Jika pesanan selesai dan dimiliki Member, tambahkan 1 stamp loyalitas
    if ord.order_status != "completed" && new_order_status == "completed" {
        if let Some(uid) = &ord.user_id {
            let _ = sqlx::query("UPDATE users SET stamps = stamps + 1 WHERE id = ?")
                .bind(uid)
                .execute(&pool)
                .await;
        }
    }

    // Jika pesanan dibatalkan, kembalikan kuota menu harian
    if ord.order_status != "cancelled" && new_order_status == "cancelled" {
        let items = sqlx::query_as::<_, OrderItemRecord>(
            "SELECT id, order_id, menu_id, menu_name, quantity, unit_price, unit_cost, item_notes FROM order_items WHERE order_id = ?",
        )
        .bind(&order_id)
        .fetch_all(&pool)
        .await
        .unwrap_or_default();

        for it in items {
            let _ = sqlx::query(
                "UPDATE menus SET daily_quota = daily_quota + ?, is_available = 1 WHERE id = ?",
            )
            .bind(it.quantity)
            .bind(it.menu_id)
            .execute(&pool)
            .await;
        }
    }

    get_order_detail(State(pool), Path(order_id))
        .await
        .into_response()
}

async fn update_store_status(
    State(pool): State<SqlitePool>,
    Json(payload): Json<UpdateStoreRequest>,
) -> impl IntoResponse {
    let open_str = if payload.is_open { "true" } else { "false" };

    let _ = sqlx::query("INSERT OR REPLACE INTO store_settings (key, value) VALUES ('is_open', ?)")
        .bind(open_str)
        .execute(&pool)
        .await;

    let _ = sqlx::query(
        "INSERT OR REPLACE INTO store_settings (key, value) VALUES ('announcement', ?)",
    )
    .bind(payload.announcement.trim())
    .execute(&pool)
    .await;

    get_store_status(State(pool)).await.into_response()
}

async fn create_menu(
    State(pool): State<SqlitePool>,
    Json(payload): Json<UpsertMenuRequest>,
) -> impl IntoResponse {
    let res = sqlx::query(
        "INSERT INTO menus (name, category, description, price, cost_price, image_url, is_available, daily_quota) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(payload.name.trim())
    .bind(payload.category.trim())
    .bind(payload.description.trim())
    .bind(payload.price)
    .bind(payload.cost_price)
    .bind(payload.image_url.unwrap_or_default().trim())
    .bind(payload.is_available)
    .bind(payload.daily_quota)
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

async fn update_menu(
    State(pool): State<SqlitePool>,
    Path(menu_id): Path<i64>,
    Json(payload): Json<UpsertMenuRequest>,
) -> impl IntoResponse {
    let res = sqlx::query(
        "UPDATE menus SET name = ?, category = ?, description = ?, price = ?, cost_price = ?, image_url = ?, is_available = ?, daily_quota = ? WHERE id = ?",
    )
    .bind(payload.name.trim())
    .bind(payload.category.trim())
    .bind(payload.description.trim())
    .bind(payload.price)
    .bind(payload.cost_price)
    .bind(payload.image_url.unwrap_or_default().trim())
    .bind(payload.is_available)
    .bind(payload.daily_quota)
    .bind(menu_id)
    .execute(&pool)
    .await;

    match res {
        Ok(_) => (
            StatusCode::OK,
            Json(serde_json::json!({ "message": "Menu berhasil diperbarui" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn delete_menu(
    State(pool): State<SqlitePool>,
    Path(menu_id): Path<i64>,
) -> impl IntoResponse {
    let _ = sqlx::query("DELETE FROM menus WHERE id = ?")
        .bind(menu_id)
        .execute(&pool)
        .await;

    (
        StatusCode::OK,
        Json(serde_json::json!({ "message": "Menu berhasil dihapus" })),
    )
        .into_response()
}

async fn list_staff(State(pool): State<SqlitePool>) -> impl IntoResponse {
    let staff = sqlx::query_as::<_, UserAccount>(
        "SELECT id, name, phone, role, default_address, stamps, created_at FROM users WHERE role IN ('staff', 'admin') ORDER BY created_at ASC",
    )
    .fetch_all(&pool)
    .await
    .unwrap_or_default();

    (StatusCode::OK, Json(staff)).into_response()
}

async fn create_staff(
    State(pool): State<SqlitePool>,
    Json(payload): Json<CreateStaffRequest>,
) -> impl IntoResponse {
    let id = uuid::Uuid::new_v4().to_string();
    let created_at = chrono::Utc::now().to_rfc3339();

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

async fn delete_staff(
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

async fn get_finance_summary(State(pool): State<SqlitePool>) -> impl IntoResponse {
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
