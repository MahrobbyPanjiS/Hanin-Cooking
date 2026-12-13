use axum::extract::FromRef;
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, SqlitePool};
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
};
use tokio::sync::Notify;

pub(crate) const ORDER_SELECT_COLS: &str = "id, queue_number, user_id, customer_name, customer_phone, delivery_location, order_mode, payment_method, payment_status, order_status, total_amount, total_cost, discount_amount, voucher_code, cash_tendered, notes, created_at, payment_proof_file, payment_proof_at, payment_confirmed_by, payment_confirmed_at";

#[derive(Clone)]
pub(crate) struct AppState {
    pub(crate) pool: SqlitePool,
    pub(crate) order_notifier: Arc<OrderBroadcaster>,
}

impl FromRef<AppState> for SqlitePool {
    fn from_ref(state: &AppState) -> Self {
        state.pool.clone()
    }
}

pub(crate) struct OrderEventItem {
    pub(crate) seq: u64,
    pub(crate) order: OrderWithItems,
}

pub(crate) struct OrderBroadcaster {
    pub(crate) notify: Notify,
    pub(crate) state: Mutex<(u64, VecDeque<OrderEventItem>)>,
}

impl OrderBroadcaster {
    pub(crate) fn new() -> Self {
        Self {
            notify: Notify::new(),
            state: Mutex::new((0, VecDeque::with_capacity(64))),
        }
    }

    pub(crate) fn publish(&self, order: OrderWithItems) {
        if let Ok(mut guard) = self.state.lock() {
            guard.0 += 1;
            let seq = guard.0;
            if guard.1.len() >= 50 {
                guard.1.pop_front();
            }
            guard.1.push_back(OrderEventItem { seq, order });
        }
        self.notify.notify_waiters();
    }

    pub(crate) fn snapshot_since(&self, last_seq: u64) -> (u64, Vec<OrderWithItems>) {
        if let Ok(guard) = self.state.lock() {
            let current_seq = guard.0;
            if last_seq == 0 || last_seq >= current_seq {
                return (current_seq, Vec::new());
            }
            let events = guard
                .1
                .iter()
                .filter(|item| item.seq > last_seq)
                .map(|item| item.order.clone())
                .collect();
            (current_seq, events)
        } else {
            (last_seq, Vec::new())
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct PushConfig {
    pub(crate) public_key: String,
    pub(crate) private_key_pem: Vec<u8>,
    pub(crate) subject: String,
}

#[derive(Deserialize)]
pub(crate) struct AdminUpdateCustomerRequest {
    pub(crate) name: String,
    pub(crate) phone: String,
    pub(crate) default_address: String,
    pub(crate) stamps: i64,
    pub(crate) pin: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct CreateOrderItemInput {
    pub(crate) menu_id: i64,
    pub(crate) quantity: i64,
    pub(crate) item_notes: Option<String>,
    #[serde(default)]
    pub(crate) variant_extra_price: Option<i64>,
}

#[derive(Deserialize)]
pub(crate) struct CreateOrderRequest {
    pub(crate) user_id: Option<String>,
    pub(crate) customer_name: String,
    pub(crate) customer_phone: Option<String>,
    pub(crate) delivery_location: String,
    pub(crate) order_mode: Option<String>,
    pub(crate) payment_method: Option<String>,
    pub(crate) voucher_code: Option<String>,
    pub(crate) voucher_codes: Option<Vec<String>>,
    pub(crate) cash_tendered: Option<i64>,
    pub(crate) notes: Option<String>,
    pub(crate) items: Vec<CreateOrderItemInput>,
}

#[derive(Deserialize)]
pub(crate) struct CreateStaffRequest {
    pub(crate) name: String,
    pub(crate) phone: String,
    pub(crate) pin: String,
}

/// Detail lengkap akun pelanggan beserta statistik dan riwayat pesanan untuk Admin
#[derive(Debug, Serialize, Deserialize)]
pub(crate) struct CustomerDetailForAdmin {
    #[serde(flatten)]
    pub(crate) user: UserAccount,
    pub(crate) total_orders: i64,
    pub(crate) completed_orders: i64,
    pub(crate) total_spent: i64,
    pub(crate) orders: Vec<OrderWithItems>,
}

#[derive(Debug, FromRow)]
pub(crate) struct CustomerPushSubscriptionRecord {
    pub(crate) endpoint: String,
    pub(crate) p256dh: String,
    pub(crate) auth: String,
}

#[derive(Deserialize)]
pub(crate) struct DeleteAssetRequest {
    pub(crate) url: String,
}

#[derive(Serialize)]
pub(crate) struct FinanceSummary {
    pub(crate) total_orders: i64,
    pub(crate) completed_orders: i64,
    pub(crate) gross_revenue: i64,
    pub(crate) total_cost: i64,
    pub(crate) net_profit: i64,
}

#[derive(Serialize)]
pub(crate) struct HealthResponse {
    pub(crate) status: String,
    pub(crate) store_name: String,
    pub(crate) message: String,
}

#[derive(Deserialize)]
pub(crate) struct LoginRequest {
    pub(crate) phone: String,
    pub(crate) pin: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub(crate) struct MenuVariantOption {
    #[serde(default)]
    pub(crate) label: String,
    #[serde(default)]
    pub(crate) price_delta: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub(crate) struct MenuVariantGroup {
    #[serde(default)]
    pub(crate) name: String,
    #[serde(default)]
    pub(crate) required: bool,
    #[serde(default)]
    pub(crate) options: Vec<MenuVariantOption>,
}

/// Struktur data untuk representasi item menu dari tabel SQLite
#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub(crate) struct MenuItem {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) category: String,
    pub(crate) description: String,
    pub(crate) price: i64,
    pub(crate) cost_price: i64,
    pub(crate) image_url: String,
    pub(crate) is_available: bool,
    pub(crate) daily_quota: i64,
    pub(crate) earns_stamp: bool,
    #[sqlx(default)]
    #[serde(default)]
    pub(crate) sort_order: i64,
    #[sqlx(default)]
    #[serde(default = "default_variants_json")]
    pub(crate) variants_json: String,
}

fn default_variants_json() -> String {
    "[]".to_string()
}

#[derive(Deserialize)]
pub(crate) struct OrderEventsQuery {
    pub(crate) last_seq: Option<u64>,
    pub(crate) order_ids: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct OrderEventsResponse {
    pub(crate) current_seq: u64,
    pub(crate) events: Vec<OrderWithItems>,
}

/// Struktur rincian item dalam satu pesanan
#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub(crate) struct OrderItemRecord {
    pub(crate) id: i64,
    pub(crate) order_id: String,
    pub(crate) menu_id: i64,
    pub(crate) menu_name: String,
    pub(crate) quantity: i64,
    pub(crate) unit_price: i64,
    pub(crate) unit_cost: i64,
    pub(crate) item_notes: String,
    #[sqlx(default)]
    #[serde(default)]
    pub(crate) menu_category: String,
}

#[derive(Serialize)]
pub(crate) struct OrderPushPayload {
    pub(crate) title: String,
    pub(crate) body: String,
    pub(crate) url: String,
    pub(crate) tag: String,
    pub(crate) icon: String,
    pub(crate) badge: String,
}

/// Struktur data pesanan utama
#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub(crate) struct OrderRecord {
    pub(crate) id: String,
    pub(crate) queue_number: i64,
    pub(crate) user_id: Option<String>,
    pub(crate) customer_name: String,
    pub(crate) customer_phone: String,
    pub(crate) delivery_location: String,
    pub(crate) order_mode: String,
    pub(crate) payment_method: String,
    pub(crate) payment_status: String,
    pub(crate) order_status: String,
    pub(crate) total_amount: i64,
    pub(crate) total_cost: i64,
    pub(crate) discount_amount: i64,
    pub(crate) voucher_code: String,
    pub(crate) cash_tendered: i64,
    pub(crate) notes: String,
    pub(crate) created_at: String,
    /// Nama file bukti QRIS (kosong = belum ada). Gambar diambil lewat GET /api/orders/:id/payment-proof
    #[sqlx(default)]
    #[serde(default)]
    pub(crate) payment_proof_file: String,
    #[sqlx(default)]
    #[serde(default)]
    pub(crate) payment_proof_at: String,
    #[sqlx(default)]
    #[serde(default)]
    pub(crate) payment_confirmed_by: String,
    #[sqlx(default)]
    #[serde(default)]
    pub(crate) payment_confirmed_at: String,
}

/// Gabungan data pesanan beserta daftar itemnya untuk dikirim ke frontend
#[derive(Debug, Serialize, Deserialize, Clone)]
pub(crate) struct OrderWithItems {
    #[serde(flatten)]
    pub(crate) order: OrderRecord,
    pub(crate) items: Vec<OrderItemRecord>,
}

#[derive(Deserialize)]
pub(crate) struct OrdersQuery {
    pub(crate) user_id: Option<String>,
    pub(crate) ids: Option<String>,
    pub(crate) active_only: Option<bool>,
    pub(crate) days: Option<i64>,
    pub(crate) all: Option<bool>,
}

#[derive(Deserialize)]
pub(crate) struct PushSubscriptionKeys {
    pub(crate) p256dh: String,
    pub(crate) auth: String,
}

#[derive(Debug, FromRow)]
pub(crate) struct PushSubscriptionRecord {
    pub(crate) endpoint: String,
    pub(crate) p256dh: String,
    pub(crate) auth: String,
    pub(crate) role: String,
}

#[derive(Deserialize)]
pub(crate) struct PushSubscriptionRequest {
    pub(crate) user_id: Option<String>,
    pub(crate) order_id: Option<String>,
    pub(crate) endpoint: String,
    pub(crate) keys: PushSubscriptionKeys,
}

#[derive(Deserialize)]
pub(crate) struct RegisterRequest {
    pub(crate) name: String,
    pub(crate) phone: String,
    pub(crate) pin: String,
    pub(crate) default_address: Option<String>,
}

/// Struktur item banner slide promo atau event pada halaman profil pelanggan
#[derive(Debug, Serialize, Deserialize, Clone)]
pub(crate) struct PromoBannerItem {
    pub(crate) id: String,
    pub(crate) image_url: String,
    #[serde(default)]
    pub(crate) tag: String,
    #[serde(default)]
    pub(crate) title: String,
    #[serde(default = "default_banner_active")]
    pub(crate) is_active: bool,
}

fn default_banner_active() -> bool {
    true
}

/// Struktur lengkap pengaturan toko, branding logo, preview link URL, QRIS, notifikasi, stamp, dan banner promo
#[derive(Debug, Serialize, Deserialize, Clone)]
pub(crate) struct StoreSettings {
    pub(crate) is_open: bool,
    pub(crate) announcement: String,
    pub(crate) store_name: String,
    pub(crate) store_subtitle: String,
    pub(crate) header_logo_url: String,
    pub(crate) header_banner_url: String,
    pub(crate) notif_icon_url: String,
    pub(crate) app_icon_url: String,
    pub(crate) site_url: String,
    pub(crate) og_title: String,
    pub(crate) og_description: String,
    pub(crate) og_image_url: String,
    pub(crate) qris_image_url: String,
    pub(crate) notif_sound: String,
    pub(crate) customer_notif_sound: String,
    pub(crate) notif_required: bool,
    pub(crate) stamp_enabled: bool,
    pub(crate) stamp_mode: String,
    pub(crate) stamp_value: i64,
    pub(crate) stamp_target: i64,
    pub(crate) stamp_reward_text: String,
    pub(crate) stamp_reward_value: i64,
    pub(crate) stamp_sticker_url: String,
    pub(crate) promo_banners: Vec<PromoBannerItem>,
    pub(crate) promo_slide_interval_ms: i64,
}

#[derive(Deserialize)]
pub(crate) struct UpdateOrderStatusRequest {
    pub(crate) order_status: Option<String>,
    pub(crate) payment_status: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct UpdateProfileRequest {
    pub(crate) name: String,
    pub(crate) default_address: String,
    pub(crate) pin: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct UpdateStoreRequest {
    pub(crate) is_open: bool,
    pub(crate) announcement: String,
    pub(crate) store_name: Option<String>,
    pub(crate) store_subtitle: Option<String>,
    pub(crate) header_logo_url: Option<String>,
    pub(crate) header_banner_url: Option<String>,
    pub(crate) notif_icon_url: Option<String>,
    pub(crate) app_icon_url: Option<String>,
    pub(crate) site_url: Option<String>,
    pub(crate) og_title: Option<String>,
    pub(crate) og_description: Option<String>,
    pub(crate) og_image_url: Option<String>,
    pub(crate) qris_image_url: Option<String>,
    pub(crate) notif_sound: Option<String>,
    pub(crate) customer_notif_sound: Option<String>,
    pub(crate) notif_required: Option<bool>,
    pub(crate) stamp_enabled: Option<bool>,
    pub(crate) stamp_mode: Option<String>,
    pub(crate) stamp_value: Option<i64>,
    pub(crate) stamp_target: Option<i64>,
    pub(crate) stamp_reward_text: Option<String>,
    pub(crate) stamp_reward_value: Option<i64>,
    pub(crate) stamp_sticker_url: Option<String>,
    pub(crate) promo_banners: Option<Vec<PromoBannerItem>>,
    pub(crate) promo_slide_interval_ms: Option<i64>,
}

#[derive(Deserialize)]
pub(crate) struct ReorderMenusRequest {
    pub(crate) ids: Vec<i64>,
}

#[derive(Deserialize)]
pub(crate) struct UploadAssetRequest {
    pub(crate) filename: String,
    pub(crate) data_base64: String,
}

#[derive(Deserialize)]
pub(crate) struct UpsertMenuRequest {
    pub(crate) name: String,
    pub(crate) category: String,
    pub(crate) description: String,
    pub(crate) price: i64,
    pub(crate) cost_price: i64,
    pub(crate) image_url: Option<String>,
    pub(crate) is_available: bool,
    pub(crate) daily_quota: i64,
    pub(crate) earns_stamp: Option<bool>,
    #[serde(default)]
    pub(crate) variants_json: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct UpsertVoucherRequest {
    pub(crate) code: String,
    pub(crate) description: Option<String>,
    pub(crate) discount_type: String,
    pub(crate) discount_value: i64,
    pub(crate) min_order: i64,
    pub(crate) daily_limit: i64,
    pub(crate) auto_apply: Option<bool>,
    pub(crate) multiply_by_qty: Option<bool>,
    pub(crate) is_active: bool,
}

/// Struktur data pengguna untuk Admin, Karyawan (Staff), dan Pelanggan (Customer)
#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub(crate) struct UserAccount {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) phone: String,
    pub(crate) role: String,
    pub(crate) default_address: String,
    pub(crate) stamps: i64,
    pub(crate) created_at: String,
}

#[derive(Serialize)]
pub(crate) struct AuthenticatedUserResponse {
    #[serde(flatten)]
    pub(crate) user: UserAccount,
    pub(crate) session_token: String,
}

#[derive(Deserialize)]
pub(crate) struct ValidateVoucherRequest {
    pub(crate) code: Option<String>,
    pub(crate) codes: Option<Vec<String>>,
    pub(crate) subtotal: i64,
    pub(crate) total_qty: Option<i64>,
}

/// Struktur data voucher diskon harian atau voucher klaim stamp
#[derive(Debug, Serialize, Deserialize, FromRow, Clone)]
pub(crate) struct VoucherRecord {
    pub(crate) id: i64,
    pub(crate) code: String,
    pub(crate) description: String,
    pub(crate) discount_type: String,
    pub(crate) discount_value: i64,
    pub(crate) min_order: i64,
    pub(crate) daily_limit: i64,
    pub(crate) auto_apply: bool,
    #[sqlx(default)]
    #[serde(default)]
    pub(crate) multiply_by_qty: bool,
    pub(crate) owner_user_id: String,
    pub(crate) is_active: bool,
    pub(crate) created_at: String,
}

/// Gabungan voucher beserta informasi pemakaian hari ini
#[derive(Debug, Serialize, Deserialize, Clone)]
pub(crate) struct VoucherWithUsage {
    #[serde(flatten)]
    pub(crate) voucher: VoucherRecord,
    pub(crate) used_today: i64,
    pub(crate) remaining_today: i64,
}

#[derive(Deserialize)]
pub(crate) struct UploadPaymentProofRequest {
    pub(crate) data_base64: String,
}