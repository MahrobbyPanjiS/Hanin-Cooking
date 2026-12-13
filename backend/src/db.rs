use crate::utils::now_wib_rfc3339;
use sqlx::SqlitePool;

/// Inisialisasi seluruh tabel SQLite, migrasi kolom tambahan, dan data awal
pub(crate) async fn init_database(pool: &SqlitePool) {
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

    let default_settings = vec![
        ("is_open", "true"),
        (
            "announcement",
            "Buka setiap hari mulai pukul 07.00 WIB. Pesan sekarang sebelum kuota habis!",
        ),
        ("store_name", "Hanin Cooking"),
        ("store_subtitle", "Nasi Daun Jeruk & Lauk Rumahan"),
        ("header_logo_url", ""),
        ("header_banner_url", ""),
        ("notif_icon_url", ""),
        ("app_icon_url", ""),
        ("site_url", ""),
        ("og_title", "Hanin Cooking — Nasi Daun Jeruk & Lauk Rumahan"),
        (
            "og_description",
            "Pesan Nasi Daun Jeruk hangat & aneka lauk rumahan langsung dari HP. Praktis, cepat, bisa antar atau ambil sendiri!",
        ),
        ("og_image_url", ""),
        ("qris_image_url", ""),
        ("notif_sound", "chime"),
        ("customer_notif_sound", "bell"),
        ("notif_required", "true"),
        ("stamp_enabled", "true"),
        ("stamp_mode", "per_item"),
        ("stamp_value", "1"),
        ("stamp_target", "10"),
        (
            "stamp_reward_text",
            "Gratis 1 Porsi Nasi Daun Jeruk Pilihan",
        ),
        ("stamp_reward_value", "15000"),
        ("stamp_sticker_url", ""),
        ("promo_banners", "[]"),
        ("promo_slide_interval_ms", "4500"),
    ];

    for (k, v) in default_settings {
        sqlx::query("INSERT OR IGNORE INTO store_settings (key, value) VALUES (?, ?)")
            .bind(k)
            .bind(v)
            .execute(pool)
            .await
            .expect("Gagal mengisi pengaturan toko awal");
    }

    // Migrasi: mode stamp lama (mis. per transaksi) diganti menjadi per porsi
    let _ = sqlx::query(
        "UPDATE store_settings SET value = 'per_item' WHERE key = 'stamp_mode' AND value NOT IN ('per_item', 'min_spend')",
    )
    .execute(pool)
    .await;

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
        CREATE TABLE IF NOT EXISTS user_sessions (
            token TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel user_sessions");

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS push_subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL DEFAULT '',
            order_id TEXT NOT NULL DEFAULT '',
            endpoint TEXT NOT NULL UNIQUE,
            p256dh TEXT NOT NULL,
            auth TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel push_subscriptions");

    // Migrasi aman untuk tabel push_subscriptions lama agar mendukung langganan pesanan tamu
    let _ =
        sqlx::query("ALTER TABLE push_subscriptions ADD COLUMN order_id TEXT NOT NULL DEFAULT ''")
            .execute(pool)
            .await;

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
            daily_quota INTEGER NOT NULL DEFAULT 50,
            earns_stamp BOOLEAN NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 0,
            variants_json TEXT NOT NULL DEFAULT '[]'
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel menus");

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS vouchers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT UNIQUE NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            discount_type TEXT NOT NULL DEFAULT 'fixed',
            discount_value INTEGER NOT NULL DEFAULT 0,
            min_order INTEGER NOT NULL DEFAULT 0,
            daily_limit INTEGER NOT NULL DEFAULT 10,
            auto_apply BOOLEAN NOT NULL DEFAULT 0,
            owner_user_id TEXT NOT NULL DEFAULT '',
            is_active BOOLEAN NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel vouchers");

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
            discount_amount INTEGER NOT NULL DEFAULT 0,
            voucher_code TEXT NOT NULL DEFAULT '',
            cash_tendered INTEGER NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            payment_proof_file TEXT NOT NULL DEFAULT '',
            payment_proof_at TEXT NOT NULL DEFAULT '',
            payment_confirmed_by TEXT NOT NULL DEFAULT '',
            payment_confirmed_at TEXT NOT NULL DEFAULT ''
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
            menu_category TEXT NOT NULL DEFAULT '',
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
    let _ = sqlx::query("ALTER TABLE orders ADD COLUMN discount_amount INTEGER NOT NULL DEFAULT 0")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE orders ADD COLUMN voucher_code TEXT NOT NULL DEFAULT ''")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE orders ADD COLUMN cash_tendered INTEGER NOT NULL DEFAULT 0")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE order_items ADD COLUMN unit_cost INTEGER NOT NULL DEFAULT 0")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE order_items ADD COLUMN menu_category TEXT NOT NULL DEFAULT ''")
        .execute(pool)
        .await;
    // Bukti pembayaran QRIS & jejak konfirmasi pembayaran
    for col in [
        "payment_proof_file",
        "payment_proof_at",
        "payment_confirmed_by",
        "payment_confirmed_at",
    ] {
        let _ = sqlx::query(&format!(
            "ALTER TABLE orders ADD COLUMN {} TEXT NOT NULL DEFAULT ''",
            col
        ))
        .execute(pool)
        .await;
    }
    let _ = sqlx::query("ALTER TABLE menus ADD COLUMN earns_stamp BOOLEAN NOT NULL DEFAULT 1")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE menus ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE menus ADD COLUMN variants_json TEXT NOT NULL DEFAULT '[]'")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE vouchers ADD COLUMN auto_apply BOOLEAN NOT NULL DEFAULT 0")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE vouchers ADD COLUMN owner_user_id TEXT NOT NULL DEFAULT ''")
        .execute(pool)
        .await;
    let _ = sqlx::query("ALTER TABLE vouchers ADD COLUMN multiply_by_qty BOOLEAN NOT NULL DEFAULT 0")
        .execute(pool)
        .await;

    // Catatan pemakaian kuota voucher per pesanan (untuk voucher kelipatan porsi)
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS voucher_usage (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id TEXT NOT NULL,
            voucher_code TEXT NOT NULL,
            units INTEGER NOT NULL DEFAULT 1
        );
        "#,
    )
    .execute(pool)
    .await
    .expect("Gagal membuat tabel voucher_usage");

    // Seed akun Admin bawaan
    let admin_exists: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users WHERE role = 'admin'")
        .fetch_one(pool)
        .await
        .unwrap_or((0,));

    if admin_exists.0 == 0 {
        let admin_id = uuid::Uuid::new_v4().to_string();
        let now = now_wib_rfc3339();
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

    // Seed akun Karyawan (Dapur) contoh
    let staff_exists: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users WHERE role = 'staff'")
        .fetch_one(pool)
        .await
        .unwrap_or((0,));

    if staff_exists.0 == 0 {
        let staff_id = uuid::Uuid::new_v4().to_string();
        let now = now_wib_rfc3339();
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
                true,
            ),
            (
                "Nasi Daun Jeruk Daging Teriyaki",
                "Paket Nasi",
                "Nasi daun jeruk hangat dipadukan irisan daging sapi saus teriyaki manis gurih.",
                18000,
                11000,
                "",
                20,
                true,
            ),
            (
                "Nasi Daun Jeruk Tuna Filet Crispy",
                "Paket Nasi",
                "Nasi daun jeruk dengan potongan ikan tuna filet goreng tepung crispy.",
                16000,
                9500,
                "",
                20,
                true,
            ),
            (
                "Nasi Daun Jeruk Oseng Jamur Tiram",
                "Paket Nasi",
                "Nasi daun jeruk dengan tumis jamur tiram pedas gurih.",
                12000,
                6000,
                "",
                25,
                true,
            ),
            (
                "Siomay Ayam (Isi 3)",
                "Lauk & Extra",
                "Siomay ayam kukus lembut cocok untuk pendamping makan siang.",
                5000,
                2500,
                "",
                40,
                false,
            ),
            (
                "Ekstra Sambal Hanin",
                "Lauk & Extra",
                "Tambahan porsi sambal racikan pedas nampol.",
                2000,
                800,
                "",
                50,
                false,
            ),
        ];

        for (name, category, desc, price, cost, img, quota, earns_stamp) in initial_menus {
            sqlx::query(
                "INSERT INTO menus (name, category, description, price, cost_price, image_url, is_available, daily_quota, earns_stamp, variants_json) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, '[]')",
            )
            .bind(name)
            .bind(category)
            .bind(desc)
            .bind(price)
            .bind(cost)
            .bind(img)
            .bind(quota)
            .bind(earns_stamp)
            .execute(pool)
            .await
            .expect("Gagal mengisi data menu bawaan");
        }
    }

    // Urutan tampil menu: menu lama/baru bawaan mengikuti id sampai admin mengaturnya
    let _ = sqlx::query("UPDATE menus SET sort_order = id WHERE sort_order = 0")
        .execute(pool)
        .await;
}