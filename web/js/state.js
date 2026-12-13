/* Modul ini mengelola state bersama, stream real-time pesanan, dan utilitas dasar aplikasi. */

/**
 * Aplikasi PWA Hanin Cooking untuk pelanggan, karyawan dapur, dan administrator.
 */

const API_BASE = (() => {
  const { origin, port } = window.location;
  if (port === "4173") {
    return origin.replace(":4173", ":3000");
  }
  if (origin.includes("-4173.")) {
    return origin.replace("-4173.", "-3000.");
  }
  return "";
})();

const STORAGE_KEYS = {
  USER: "hanin_user_session",
  CART: "hanin_cart_items",
  GUEST_ORDERS: "hanin_guest_order_ids",
  ORDER_MODE: "hanin_order_mode",
  SAVED_LOGIN: "hanin_saved_login",
  SAVED_DELIVERY_ADDRESS: "hanin_saved_delivery_address",
  REALTIME_ALERT: "hanin_realtime_alert_enabled",
  CUSTOMER_NOTIF_SOUND: "hanin_customer_notif_sound",
  CUSTOMER_NOTIF_VOLUME: "hanin_customer_notif_volume",
  KEEP_SCREEN_AWAKE: "hanin_keep_screen_awake",
};

const DEFAULT_STORE_ICON_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%230F241D'/%3E%3Cpath d='M20 42c0-10 8-19 24-20-1 16-10 24-20 24-3 0-4-2-4-4z' fill='%23E85D2A'/%3E%3C/svg%3E";

function clampNotifVolume(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0.85;
  return Math.max(0, Math.min(1, num));
}

function loadSavedCustomerVolume() {
  const raw = localStorage.getItem(STORAGE_KEYS.CUSTOMER_NOTIF_VOLUME);
  if (raw === null || raw === "") return 0.85;
  return clampNotifVolume(raw);
}

const state = {
  route: resolveRoute(),
  activeTab: "home", // Tab aktif: beranda, riwayat, atau profil.
  authTab: "login", // Tab autentikasi: masuk atau pendaftaran.
  registerDraft: {
    name: "",
    phone: "",
    pin: "",
    default_address: "",
  },
  // Isian form Masuk; otomatis terisi dari akun tersimpan jika fitur "ingat akun" aktif.
  loginDraft: {
    phone: (loadJson(STORAGE_KEYS.SAVED_LOGIN, null) || {}).phone || "",
    pin: (loadJson(STORAGE_KEYS.SAVED_LOGIN, null) || {}).pin || "",
  },
  loginRemember: Boolean((loadJson(STORAGE_KEYS.SAVED_LOGIN, null) || {}).phone), // centang "ingat akun" di form Masuk
  registerRemember: true, // centang "simpan otomatis" di form Daftar Baru
  showPin: { login: false, register: false }, // status tampil/sembunyi PIN
  adminTab: "orders", // Tab administrasi yang sedang aktif.
  store: {
    is_open: true,
    announcement: "Memuat info toko...",
    store_name: "Hanin Cooking",
    store_subtitle: "Nasi Daun Jeruk & Lauk Rumahan",
    header_logo_url: "",
    header_banner_url: "",
    notif_icon_url: "",
    app_icon_url: "",
    site_url: "",
    og_title: "Hanin Cooking — Nasi Daun Jeruk & Lauk Rumahan",
    og_description:
      "Pesan Nasi Daun Jeruk hangat & aneka lauk rumahan langsung dari HP. Praktis, cepat, bisa antar atau ambil sendiri!",
    og_image_url: "",
    qris_image_url: "",
    notif_sound: "chime",
    customer_notif_sound: "bell",
    notif_required: true,
    stamp_enabled: true,
    stamp_mode: "per_item",
    stamp_value: 1,
    stamp_target: 10,
    stamp_reward_text: "Gratis 1 Porsi Nasi Daun Jeruk Pilihan",
    stamp_reward_value: 13000,
    stamp_sticker_url: "",
    promo_banners: [],
    promo_slide_interval_ms: 4500,
  },
  menus: [],
  autoVouchers: [],
  selectedCategory: "Semua",
  searchQuery: "",
  orderMode: localStorage.getItem(STORAGE_KEYS.ORDER_MODE) || "delivery",
  cart: loadJson(STORAGE_KEYS.CART, {}),
  variantModal: null, // State modal pemilihan varian menu (Opsi B).
  user: loadJson(STORAGE_KEYS.USER, null),
  guestOrderIds: loadJson(STORAGE_KEYS.GUEST_ORDERS, []),
  orders: [],
  kitchenOrders: [],
  lastMaxQueue: 0,
  notifPermission: typeof Notification !== "undefined" ? Notification.permission : "unsupported",
  pushSubscribed: false,
  realtimeAlertEnabled: localStorage.getItem(STORAGE_KEYS.REALTIME_ALERT) === "true",
  realtimeLastSeq: 0,
  realtimeStreamRunning: false,
  announcedOrderIds: new Set(),

  // Fitur layar tetap menyala (Screen Wake Lock) untuk perangkat kasir/dapur/admin.
  keepScreenAwake: localStorage.getItem(STORAGE_KEYS.KEEP_SCREEN_AWAKE) === "true",
  wakeLockActive: false,
  wakeLockSentinel: null,

  // Pengaturan suara & volume khusus notifikasi pesanan diproses/diantar/selesai untuk pelanggan.
  customerNotifSound: localStorage.getItem(STORAGE_KEYS.CUSTOMER_NOTIF_SOUND) || "",
  customerNotifVolume: loadSavedCustomerVolume(),

  // Status ringkas vs mode edit form pada bagian "Pengaturan Akun & Alamat Default" di Profil.
  profileAccountEditing: false,

  // Filter tampilan riwayat pesanan khusus karyawan (staff dan admin).
  staffHistoryRangePreset: "today", // Pilihan cepat: today (hari ini), week (7 hari), month (30 hari), custom, all.
  staffHistoryCustomDays: 3, // Jumlah hari kustom ke belakang saat preset "custom" dipilih.
  staffHistoryStatusFilter: "all", // Filter status: all, active, completed, cancelled.
  staffHistorySearchQuery: "", // Kata kunci pencarian pesanan pada riwayat karyawan.

  // Status dan nilai formulir checkout.
  checkoutOpen: false,
  checkoutName: "",
  checkoutPhone: "",
  checkoutAddress: localStorage.getItem(STORAGE_KEYS.SAVED_DELIVERY_ADDRESS) || "",
  checkoutPickupNote: "Ambil di Tempat",
  checkoutPaymentMethod: "cash",
  checkoutCashMode: "exact", // Mode pembayaran tunai: uang pas atau nominal khusus.
  checkoutCashAmount: 0,
  checkoutNotes: "",
  voucherCodeInput: "",
  selectedVoucherCodes: [], // Daftar kode voucher aktif yang ter-ceklis (mendukung multi-voucher).
  appliedVoucher: null, // Ringkasan voucher yang sedang diterapkan pada keranjang.
  voucherManuallyRemoved: false,

  // Data pesanan untuk popup QRIS setelah checkout & modal preview bukti bayar global.
  qrisModalOrder: null,
  paymentProofPreview: null,
  paymentProofPreviewOrder: null,
  isUploadingPaymentProof: false,
  paymentProofCache: {},

  // Data dan status panel administrasi.
  finance: { total_orders: 0, completed_orders: 0, gross_revenue: 0, total_cost: 0, net_profit: 0 },
  financeDisplay: { gross_revenue: 0, total_cost: 0, net_profit: 0, initialized: false },
  seenAdminOrderIds: new Set(),
  adminOrderStatuses: {},
  adminOrdersInitialized: false,
  lastAdminRenderedTab: "",
  staffList: [],
  vouchersList: [],
  customersList: [],
  customerSearchQuery: "",
  selectedCustomerId: null,
  editingCustomerId: null,
  editingMenu: null,
  menuImageDraft: "",
  menuVariantsDraft: [],
  isUploadingAsset: false,
  isClaimingStamp: false,
  editingVoucher: null,
  qrisUrlDraft: "",
  stampStickerUrlDraft: "",
  notifSoundDraft: "chime",
  customerNotifSoundDraft: "bell",
  promoBannersDraft: null,
  promoSlideIntervalDraftSec: null,

  // Manajemen penyimpanan bukti pembayaran QRIS (Admin).
  adminPaymentProofs: [],
  adminPaymentProofsSummary: { total_files: 0, total_size_bytes: 0, orphan_count: 0 },
  isLoadingPaymentProofs: false,
  isDeletingPaymentProofs: false,

  // Draft branding toko, ikon aplikasi/notifikasi, & preview link URL (Open Graph).
  storeNameDraft: null,
  storeSubtitleDraft: null,
  headerLogoUrlDraft: null,
  headerBannerUrlDraft: null,
  notifIconUrlDraft: null,
  appIconUrlDraft: null,
  siteUrlDraft: null,
  ogTitleDraft: null,
  ogDescriptionDraft: null,
  ogImageUrlDraft: null,

  // Daftar URL unggahan sementara (/uploads/...) yang belum disimpan agar otomatis terhapus jika diganti/batal.
  pendingUploadedAssets: [],
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function resolveRoute() {
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (path.startsWith("/dapur") || hash.startsWith("#/dapur")) return "dapur";
  if (path.startsWith("/admin") || hash.startsWith("#/admin")) return "admin";
  return "customer";
}

function navigateTo(targetRoute, targetTab = null) {
  const pathMap = {
    customer: "/",
    dapur: "/dapur",
    admin: "/admin",
  };
  const nextPath = pathMap[targetRoute] || "/";
  if (targetTab) {
    state.activeTab = targetTab;
  }
  if (window.location.pathname !== nextPath) {
    window.history.pushState({}, "", nextPath);
  }
  state.route = targetRoute;
  refreshRouteData();
  startOrderRealtimeListener();
  syncScreenWakeLockState();
  render();
}

window.addEventListener("popstate", () => {
  state.route = resolveRoute();
  refreshRouteData();
  startOrderRealtimeListener();
  syncScreenWakeLockState();
  render();
});

function formatRupiah(amount) {
  return "Rp " + Number(amount || 0).toLocaleString("id-ID");
}

function getShortOrderCode(orderId) {
  const clean = String(orderId || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (!clean) return "------";
  return clean.slice(0, 6);
}

function formatFileSizeBytes(bytes) {
  const num = Math.max(0, Number(bytes || 0));
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function getOrderPaymentProofUrl(order) {
  if (!order) return "";
  if (order.payment_proof_file && typeof getCachedPaymentProofUrl === "function") {
    const cachedBlob = getCachedPaymentProofUrl(order.id, order.payment_proof_file);
    if (cachedBlob) return cachedBlob;
  }
  const direct = typeof order.payment_proof_url === "string" ? order.payment_proof_url.trim() : "";
  if (direct) return direct;
  const cached = order.id && state.paymentProofCache ? state.paymentProofCache[order.id] : null;
  return cached && typeof cached.image_url === "string" ? cached.image_url.trim() : "";
}

function openPaymentProofPreview(orderId) {
  const oid = String(orderId || "").trim();
  if (!oid) return;
  const target =
    (Array.isArray(state.orders) ? state.orders.find((o) => o.id === oid) : null) ||
    (Array.isArray(state.kitchenOrders) ? state.kitchenOrders.find((o) => o.id === oid) : null);
  if (!target) {
    showToast("Data pesanan tidak ditemukan.");
    return;
  }
  state.paymentProofPreviewOrder = target;
  state.paymentProofPreview = target;
  if (target.payment_proof_file && typeof ensureOrderPaymentProofUrl === "function") {
    ensureOrderPaymentProofUrl(target.id, target.payment_proof_file);
  }
  if (typeof render === "function") render();
}

function closePaymentProofPreview() {
  state.paymentProofPreviewOrder = null;
  state.paymentProofPreview = null;
  if (typeof render === "function") render();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getStoreDisplayName() {
  const name = state.store && typeof state.store.store_name === "string" ? state.store.store_name.trim() : "";
  return name || "Hanin Cooking";
}

function getStoreNotificationIcon() {
  if (!state.store) return DEFAULT_STORE_ICON_DATA_URI;
  const candidate =
    (state.store.notif_icon_url || "").trim() ||
    (state.store.app_icon_url || "").trim() ||
    (state.store.header_logo_url || "").trim();
  return candidate || DEFAULT_STORE_ICON_DATA_URI;
}

function getEffectiveCustomerSound() {
  const customPref = (state.customerNotifSound || "").trim();
  if (customPref) return customPref;
  const storePref = state.store && typeof state.store.customer_notif_sound === "string"
    ? state.store.customer_notif_sound.trim()
    : "";
  return storePref || "bell";
}

function getSoundLabel(soundValue) {
  const v = String(soundValue || "").trim();
  if (v === "chime") return "Chime Lembut";
  if (v === "bell") return "Bel Kasir Ting-Tong";
  if (v === "alarm") return "Alarm Tegas";
  if (v.startsWith("/") || v.startsWith("http")) return "Suara Kustom Toko";
  return v || "Bawaan";
}

function getNotificationPermissionLabel() {
  if (typeof Notification === "undefined") return "Tidak didukung browser ini";
  if (Notification.permission === "granted") return "Aktif (diizinkan)";
  if (Notification.permission === "denied") return "Diblokir — ubah lewat pengaturan situs";
  return "Belum diizinkan";
}

function getEffectiveIncomingOrderSound() {
  const storePref = state.store && typeof state.store.notif_sound === "string"
    ? state.store.notif_sound.trim()
    : "";
  return storePref || "chime";
}

function syncBrandMetadataToDocument() {
  if (typeof document === "undefined" || !state.store) return;

  const storeName = getStoreDisplayName();
  const subtitle = (state.store.store_subtitle || "").trim();
  document.title = subtitle ? `${storeName} — ${subtitle}` : storeName;

  const chosenAppIcon =
    (state.store.app_icon_url || "").trim() ||
    (state.store.header_logo_url || "").trim() ||
    DEFAULT_STORE_ICON_DATA_URI;

  let iconLink = document.querySelector('link[rel="icon"]');
  if (!iconLink) {
    iconLink = document.createElement("link");
    iconLink.setAttribute("rel", "icon");
    document.head.appendChild(iconLink);
  }
  if (iconLink.getAttribute("href") !== chosenAppIcon) {
    iconLink.setAttribute("href", chosenAppIcon);
  }

  let appleIconLink = document.querySelector('link[rel="apple-touch-icon"]');
  if (!appleIconLink) {
    appleIconLink = document.createElement("link");
    appleIconLink.setAttribute("rel", "apple-touch-icon");
    document.head.appendChild(appleIconLink);
  }
  if (appleIconLink.getAttribute("href") !== chosenAppIcon) {
    appleIconLink.setAttribute("href", chosenAppIcon);
  }
}

let toastTimer = null;
function showToast(message) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 4200);
}

/* ==================== PENGATURAN SUARA, VOLUME, DOWNLOAD & PENGATURAN APLIKASI ==================== */

function setCustomerNotificationSound(soundValue) {
  const clean = String(soundValue || "").trim();
  state.customerNotifSound = clean;
  if (clean) {
    localStorage.setItem(STORAGE_KEYS.CUSTOMER_NOTIF_SOUND, clean);
  } else {
    localStorage.removeItem(STORAGE_KEYS.CUSTOMER_NOTIF_SOUND);
  }
}

function setCustomerNotificationVolume(volumeValue, shouldRender = false) {
  const clamped = clampNotifVolume(volumeValue);
  state.customerNotifVolume = clamped;
  localStorage.setItem(STORAGE_KEYS.CUSTOMER_NOTIF_VOLUME, String(clamped));
  if (shouldRender && typeof render === "function") {
    render();
  }
}

function buildSyntheticWavBlob(soundType, volume = 0.85) {
  const sampleRate = 22050;
  const durationSec = soundType === "alarm" ? 0.65 : 0.72;
  const numSamples = Math.floor(sampleRate * durationSec);
  const ampScale = Math.max(0.05, Math.min(1.0, clampNotifVolume(volume)));
  const samples = new Float32Array(numSamples);

  const addTone = (freq, startSec, lenSec, waveType, peakGain) => {
    const startIdx = Math.max(0, Math.floor(startSec * sampleRate));
    const endIdx = Math.min(numSamples, Math.floor((startSec + lenSec) * sampleRate));
    for (let i = startIdx; i < endIdx; i++) {
      const t = (i - startIdx) / sampleRate;
      const env = Math.pow(Math.max(0, 1 - t / lenSec), 1.6);
      const phase = 2 * Math.PI * freq * t;
      let wave = 0;
      if (waveType === "triangle") {
        wave = (2 / Math.PI) * Math.asin(Math.sin(phase));
      } else if (waveType === "sawtooth") {
        wave = 2 * ((freq * t) % 1) - 1;
      } else {
        wave = Math.sin(phase);
      }
      samples[i] += wave * peakGain * ampScale * env;
    }
  };

  if (soundType === "bell") {
    addTone(1318.51, 0.0, 0.42, "triangle", 0.42);
    addTone(1661.22, 0.12, 0.44, "triangle", 0.42);
    addTone(1975.53, 0.24, 0.46, "triangle", 0.42);
  } else if (soundType === "alarm") {
    addTone(880, 0.0, 0.16, "sawtooth", 0.36);
    addTone(880, 0.22, 0.16, "sawtooth", 0.36);
    addTone(880, 0.44, 0.17, "sawtooth", 0.36);
  } else {
    addTone(587.33, 0.0, 0.36, "sine", 0.42);
    addTone(880, 0.16, 0.38, "sine", 0.42);
  }

  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clampedSample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clampedSample < 0 ? clampedSample * 0x8000 : clampedSample * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

async function downloadNotificationSoundFile(soundValue, labelPrefix = "hanin-notif") {
  const chosen = String(soundValue || "chime").trim() || "chime";
  const safePrefix = String(labelPrefix || "hanin-notif")
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-");

  try {
    if (chosen.startsWith("/") || chosen.startsWith("http://") || chosen.startsWith("https://")) {
      const cleanPath = chosen.split("?")[0];
      const extMatch = cleanPath.match(/\.([a-z0-9]{2,6})$/i);
      const ext = extMatch ? extMatch[1].toLowerCase() : "mp3";
      const fileUrl = chosen.startsWith("/") ? `${API_BASE}${chosen}` : chosen;
      const resp = await fetch(fileUrl);
      if (!resp.ok) throw new Error("Gagal mengambil file audio");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safePrefix}-custom.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      showToast(`File suara (${safePrefix}-custom.${ext}) berhasil diunduh!`);
      return;
    }

    const wavBlob = buildSyntheticWavBlob(chosen, 0.9);
    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safePrefix}-${chosen}.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    showToast(`File suara (${safePrefix}-${chosen}.wav) berhasil diunduh!`);
  } catch (err) {
    console.error("Gagal mengunduh file suara:", err);
    showToast("Gagal mengunduh file suara notifikasi.");
  }
}

function getAppNotificationGuideText() {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const isAndroid = /android/i.test(ua);
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isEdge = /edg\//i.test(ua);
  const isChrome = /chrome|crios/i.test(ua) && !isEdge;

  if (isAndroid) {
    return "Android: Buka Setelan HP > Aplikasi > Chrome/Browser > Notifikasi (atau ketuk ikon gembok di alamat situs > Izin > Notifikasi).";
  }
  if (isIos) {
    return "iPhone/iPad: Buka Pengaturan iPhone > Safari / Aplikasi > Pemberitahuan, lalu aktifkan Izinkan Pemberitahuan.";
  }
  if (isChrome || isEdge) {
    return "Browser Desktop/Android: Buka Pengaturan Situs / Izin Notifikasi browser untuk situs ini agar suara & notifikasi tidak diblokir.";
  }
  return "Buka Pengaturan Browser / Pengaturan Aplikasi di perangkat lalu izinkan Notifikasi & Suara untuk situs ini.";
}

function closeNotificationGuideDialog() {
  const existing = document.getElementById("notifGuideDialog");
  if (existing) existing.remove();
}

function openAppNotificationSettings() {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const isAndroid = /android/i.test(ua);
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isEdge = /edg\//i.test(ua);
  const isChrome = /chrome|crios/i.test(ua) && !isEdge;

  let settingsUrl = "";
  let steps = [];

  if (isAndroid) {
    steps = [
      "Jika aplikasi dipasang di layar utama: tekan lama ikon aplikasi, pilih Info aplikasi, lalu Notifikasi, dan aktifkan.",
      "Jika dibuka lewat Chrome: ketuk ikon gembok / info di sebelah alamat situs, pilih Izin, lalu Notifikasi, dan pilih Izinkan.",
      "Atau lewat menu Chrome (titik tiga), Setelan, Setelan situs, Notifikasi, lalu izinkan situs ini.",
    ];
  } else if (isIos) {
    steps = [
      "Buka Pengaturan iPhone, lalu Pemberitahuan.",
      "Pilih aplikasi (Safari atau ikon aplikasi di layar utama), lalu aktifkan Izinkan Pemberitahuan.",
    ];
  } else if (isEdge || isChrome) {
    settingsUrl = isEdge
      ? "edge://settings/content/notifications"
      : "chrome://settings/content/notifications";
    steps = [
      "Salin alamat di atas dengan tombol Salin Alamat.",
      "Buka tab baru, tempel di address bar, lalu tekan Enter.",
      "Cari situs ini di daftar, lalu ubah izin Notifikasi menjadi Izinkan.",
    ];
  } else {
    steps = [getAppNotificationGuideText()];
  }

  closeNotificationGuideDialog();

  const permissionLabel =
    typeof getNotificationPermissionLabel === "function" ? getNotificationPermissionLabel() : "";
  const overlay = document.createElement("div");
  overlay.id = "notifGuideDialog";
  overlay.className = "modal-backdrop center-align";
  overlay.innerHTML = `
    <div class="center-modal-card">
      <div class="sheet-header">
        <h2 class="sheet-title">Pengaturan Notifikasi</h2>
        <button type="button" class="close-btn" data-notif-guide-close aria-label="Tutup">✕</button>
      </div>
      <p style="font-size:12.5px; color:var(--text-muted); margin:0 0 10px;">
        Browser tidak mengizinkan halaman web membuka pengaturan HP atau browser secara langsung, jadi buka manual dengan langkah berikut.
        ${permissionLabel ? `<br />Izin saat ini: <strong>${escapeHtml(permissionLabel)}</strong>` : ""}
      </p>
      ${
        settingsUrl
          ? `<div class="mono" style="background:#FAF7F0; border:1px solid var(--border-subtle); border-radius:10px; padding:9px 10px; font-size:12px; word-break:break-all; margin-bottom:10px;">${escapeHtml(settingsUrl)}</div>`
          : ""
      }
      <ol style="font-size:13px; line-height:1.5; padding-left:18px; margin:0 0 14px;">
        ${steps.map((step) => `<li style="margin-bottom:6px;">${escapeHtml(step)}</li>`).join("")}
      </ol>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${settingsUrl ? `<button type="button" class="btn-primary" data-notif-guide-copy>Salin Alamat</button>` : ""}
        <button type="button" class="btn-secondary" style="width:100%; padding:11px;" data-notif-guide-close>Tutup</button>
      </div>
    </div>
  `;

  overlay.addEventListener("click", (event) => {
    if (event.target === overlay || event.target.closest("[data-notif-guide-close]")) {
      closeNotificationGuideDialog();
      return;
    }
    if (event.target.closest("[data-notif-guide-copy]")) {
      if (typeof navigator.clipboard !== "undefined" && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(settingsUrl)
          .then(() => showToast("Alamat disalin. Tempel di address bar tab baru."))
          .catch(() => showToast("Gagal menyalin. Salin alamat di atas secara manual."));
      } else {
        showToast("Salin alamat di atas secara manual.");
      }
    }
  });

  document.body.appendChild(overlay);
}

/* ==================== SCREEN WAKE LOCK (LAYAR KASIR TETAP NYALA) ==================== */

function isScreenWakeLockSupported() {
  return (
    typeof navigator !== "undefined" &&
    "wakeLock" in navigator &&
    navigator.wakeLock !== null &&
    typeof navigator.wakeLock.request === "function"
  );
}

async function acquireScreenWakeLock(options = {}) {
  const silent = Boolean(options && options.silent);
  if (!isInternalStaffOrAdmin()) {
    state.wakeLockActive = false;
    return false;
  }

  if (!isScreenWakeLockSupported()) {
    state.wakeLockActive = false;
    if (!silent) {
      if (typeof window !== "undefined" && !window.isSecureContext) {
        showToast("Fitur layar tetap nyala butuh koneksi HTTPS atau localhost.");
      } else {
        showToast("Browser perangkat ini belum mendukung fitur layar tetap nyala otomatis.");
      }
    }
    return false;
  }

  if (typeof document !== "undefined" && document.hidden) {
    return false;
  }

  if (state.wakeLockSentinel && !state.wakeLockSentinel.released) {
    state.wakeLockActive = true;
    return true;
  }

  try {
    const sentinel = await navigator.wakeLock.request("screen");
    state.wakeLockSentinel = sentinel;
    state.wakeLockActive = true;

    sentinel.addEventListener("release", () => {
      state.wakeLockActive = false;
      if (state.wakeLockSentinel === sentinel) {
        state.wakeLockSentinel = null;
      }
      if (typeof requestSafeRender === "function") {
        requestSafeRender();
      } else if (typeof render === "function") {
        render();
      }
    });

    return true;
  } catch (err) {
    state.wakeLockActive = false;
    state.wakeLockSentinel = null;
    if (!silent) {
      if (typeof window !== "undefined" && !window.isSecureContext) {
        showToast("Gagal mengunci layar: buka aplikasi melalui HTTPS.");
      } else {
        showToast("Layar belum bisa dikunci nyala (pastikan mode hemat daya baterai tidak aktif).");
      }
    }
    return false;
  }
}

async function releaseScreenWakeLock() {
  const current = state.wakeLockSentinel;
  state.wakeLockSentinel = null;
  state.wakeLockActive = false;
  if (current) {
    try {
      await current.release();
    } catch {
      // Abaikan jika sentinel sudah dilepas otomatis oleh browser.
    }
  }
}

async function setKeepScreenAwake(enabled, options = {}) {
  const silent = Boolean(options && options.silent);
  const nextEnabled = Boolean(enabled);
  state.keepScreenAwake = nextEnabled;
  localStorage.setItem(STORAGE_KEYS.KEEP_SCREEN_AWAKE, nextEnabled ? "true" : "false");

  if (nextEnabled) {
    const acquired = await acquireScreenWakeLock({ silent });
    if (!silent && acquired) {
      showToast("☀️ Layar Tetap Nyala AKTIF — layar kasir tidak akan mati otomatis.");
    }
    if (typeof render === "function") {
      render();
    }
    return acquired;
  }

  await releaseScreenWakeLock();
  if (!silent) {
    showToast("🌙 Layar Tetap Nyala NONAKTIF.");
  }
  if (typeof render === "function") {
    render();
  }
  return false;
}

async function toggleKeepScreenAwake() {
  return setKeepScreenAwake(!state.keepScreenAwake, { silent: false });
}

async function syncScreenWakeLockState() {
  if (!isInternalStaffOrAdmin()) {
    if (state.wakeLockSentinel || state.wakeLockActive) {
      await releaseScreenWakeLock();
    }
    return;
  }

  if (state.keepScreenAwake) {
    if (
      typeof document !== "undefined" &&
      !document.hidden &&
      (!state.wakeLockSentinel || state.wakeLockSentinel.released)
    ) {
      const ok = await acquireScreenWakeLock({ silent: true });
      if (ok) {
        if (typeof requestSafeRender === "function") {
          requestSafeRender();
        } else if (typeof render === "function") {
          render();
        }
      }
    }
  } else if (state.wakeLockSentinel || state.wakeLockActive) {
    await releaseScreenWakeLock();
  }
}

/* ==================== NOTIFIKASI REAL-TIME, SUARA & WEB PUSH ==================== */

let sharedAudioContext = null;

function unlockOrderAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      if (!sharedAudioContext) {
        sharedAudioContext = new AudioCtx();
      }
      if (sharedAudioContext.state === "suspended") {
        sharedAudioContext.resume().catch(() => {});
      }
    }
  } catch {
    // Abaikan jika browser membatasi AudioContext.
  }
}

document.addEventListener("pointerdown", unlockOrderAudio, { passive: true });
document.addEventListener("keydown", unlockOrderAudio, { passive: true });

function decodeVapidPublicKey(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = window.atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function subscribeStaffPushNotifications() {
  if (!state.user || !["staff", "admin"].includes(state.user.role)) {
    state.pushSubscribed = false;
    return false;
  }
  if (typeof Notification === "undefined" || Notification.permission !== "granted") {
    state.pushSubscribed = false;
    throw new Error("Izin notifikasi sistem belum aktif.");
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    state.pushSubscribed = false;
    throw new Error("Browser ini belum mendukung Web Push.");
  }

  const keyResponse = await apiFetch("/api/push/vapid-public-key");
  if (!keyResponse.public_key) {
    state.pushSubscribed = false;
    throw new Error("Kunci publik Web Push belum tersedia.");
  }

  const applicationServerKey = decodeVapidPublicKey(keyResponse.public_key);
  const registeredWorker = await navigator.serviceWorker.getRegistration();
  if (!registeredWorker) {
    state.pushSubscribed = false;
    throw new Error("Service Worker belum terdaftar.");
  }
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && subscription.options.applicationServerKey) {
    const existingKey = new Uint8Array(subscription.options.applicationServerKey);
    const keyChanged =
      existingKey.length !== applicationServerKey.length ||
      existingKey.some((byte, index) => byte !== applicationServerKey[index]);
    if (keyChanged) {
      await subscription.unsubscribe();
      subscription = null;
    }
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }

  await apiFetch("/api/push/subscribe", {
    method: "POST",
    body: JSON.stringify({
      user_id: state.user.id,
      ...subscription.toJSON(),
    }),
  });
  state.pushSubscribed = true;
  return true;
}

function requestOsNotificationPermissionSafe() {
  return new Promise((resolve, reject) => {
    if (typeof Notification === "undefined" || typeof Notification.requestPermission !== "function") {
      reject(new Error("API Notification tidak tersedia di browser ini"));
      return;
    }
    try {
      const result = Notification.requestPermission((legacyPerm) => {
        resolve(legacyPerm);
      });
      if (result && typeof result.then === "function") {
        result.then(resolve).catch(reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

async function requestBrowserNotification() {
  unlockOrderAudio();
  state.realtimeAlertEnabled = true;
  localStorage.setItem(STORAGE_KEYS.REALTIME_ALERT, "true");
  playOrderSound();
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate([150, 80, 150]);
  }
  startOrderRealtimeListener();

  if (!window.isSecureContext) {
    showToast("Suara & getar real-time aktif! Untuk notif saat HP dikunci, buka via HTTPS.");
    render();
    return;
  }

  if (typeof Notification === "undefined") {
    showToast("Suara & getar real-time aktif di browser ini.");
    render();
    return;
  }

  try {
    const perm = await requestOsNotificationPermissionSafe();
    state.notifPermission = perm;
    if (perm === "granted") {
      try {
        new Notification(getStoreDisplayName(), {
          body: "Notifikasi pesanan & suara real-time aktif!",
          icon: getStoreNotificationIcon(),
        });
      } catch {
        // Abaikan apabila popup sistem dibatasi saat halaman terbuka.
      }
      if (state.user && ["staff", "admin"].includes(state.user.role)) {
        try {
          await subscribeStaffPushNotifications();
          showToast("Suara real-time & Web Push latar berhasil diaktifkan!");
        } catch (err) {
          console.error("Gagal mendaftarkan Web Push:", err);
          showToast(`Suara real-time aktif (Web Push latar belum siap: ${err.message})`);
        }
      } else {
        showToast("Notifikasi browser & suara real-time aktif!");
      }
    } else if (perm === "denied") {
      state.pushSubscribed = false;
      showToast("Suara & getar di layar aktif. Izin notif sistem sedang diblokir browser.");
    } else {
      showToast("Suara & getar real-time aktif di layar aplikasi.");
    }
  } catch (err) {
    console.error("Izin notifikasi sistem dibatasi browser:", err);
    showToast("Suara & getar real-time aktif! (Browser HP membatasi pop-up notif sistem)");
  }
  render();
}

function playSyntheticSound(soundType, volume = 0.85) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioContext) {
      sharedAudioContext = new AudioCtx();
    }
    const ctx = sharedAudioContext;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const vol = Math.max(0.02, Math.min(1.0, clampNotifVolume(volume)));

    if (soundType === "bell") {
      const notes = [1318.51, 1661.22, 1975.53];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + idx * 0.12);
        gain.gain.setValueAtTime(0.28 * vol, now + idx * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.12);
        osc.stop(now + idx * 0.12 + 0.46);
      });
    } else if (soundType === "alarm") {
      [0, 0.22, 0.44].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(880, now + offset);
        gain.gain.setValueAtTime(0.24 * vol, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.17);
      });
    } else {
      const notes = [587.33, 880];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.16);
        gain.gain.setValueAtTime(0.26 * vol, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.38);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.39);
      });
    }
  } catch {
    // Abaikan kegagalan pemutaran otomatis sebelum interaksi pengguna pertama.
  }
}

function playOrderSound(overrideSound = null, overrideVolume = null) {
  const soundType = overrideSound || getEffectiveIncomingOrderSound();
  const vol = overrideVolume !== null && overrideVolume !== undefined ? clampNotifVolume(overrideVolume) : 1.0;

  if (soundType.startsWith("/") || soundType.startsWith("http")) {
    try {
      const audio = new Audio(soundType);
      audio.volume = vol;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          playSyntheticSound("chime", vol);
        });
      }
      return;
    } catch {
      playSyntheticSound("chime", vol);
      return;
    }
  }

  playSyntheticSound(soundType, vol);
}

function playCustomerProcessingSound(overrideSound = null, overrideVolume = null) {
  const soundType = overrideSound || getEffectiveCustomerSound();
  const vol = overrideVolume !== null && overrideVolume !== undefined
    ? clampNotifVolume(overrideVolume)
    : clampNotifVolume(state.customerNotifVolume);
  playOrderSound(soundType, vol);
}

function triggerIncomingOrderAlert(orderObj) {
  if (!orderObj) return;
  if (orderObj.id && state.announcedOrderIds.has(orderObj.id)) {
    return;
  }
  if (orderObj.id) {
    state.announcedOrderIds.add(orderObj.id);
  }

  playOrderSound(getEffectiveIncomingOrderSound(), 1.0);
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate([250, 120, 250, 120, 300]);
  }

  const queueLabel = String(orderObj.queue_number || 0).padStart(2, "0");
  const itemsPreview = Array.isArray(orderObj.items)
    ? orderObj.items.map((it) => `${it.quantity}x ${it.menu_name}`).join(", ")
    : "";
  const title = `Pesanan Baru #${queueLabel} — ${getStoreDisplayName()}`;
  const body = `${orderObj.customer_name} • ${orderObj.delivery_location}${itemsPreview ? ` (${itemsPreview})` : ""} • ${formatRupiah(orderObj.total_amount)}`;

  showToast(`🔔 ${title}: ${orderObj.customer_name} (${formatRupiah(orderObj.total_amount)})`);

  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    try {
      new Notification(title, {
        body,
        icon: getStoreNotificationIcon(),
      });
    } catch {
      // Abaikan jika sistem operasi membatasi notifikasi pada tab aktif.
    }
  }
}

function isStaffOrAdminAccount() {
  return Boolean(state.user && ["staff", "admin"].includes(state.user.role));
}

function isInternalStaffOrAdmin() {
  return Boolean(isStaffOrAdminAccount() && state.user.session_token);
}

async function startOrderRealtimeListener() {
  if (state.realtimeStreamRunning || !isInternalStaffOrAdmin()) {
    return;
  }
  state.realtimeStreamRunning = true;

  while (isInternalStaffOrAdmin()) {
    try {
      const data = await apiFetch(
        `/api/orders/events?last_seq=${encodeURIComponent(state.realtimeLastSeq)}`,
        { cache: "no-store" }
      );
      if (typeof data.current_seq === "number") {
        state.realtimeLastSeq = data.current_seq;
      }
      if (Array.isArray(data.events) && data.events.length > 0) {
        for (const newOrder of data.events) {
          triggerIncomingOrderAlert(newOrder);
        }
        if (typeof refreshRouteData === "function") {
          await refreshRouteData({ background: true });
        }
      }
    } catch {
      await new Promise((r) => setTimeout(r, 2500));
    }
  }

  state.realtimeStreamRunning = false;
}

setTimeout(() => {
  startOrderRealtimeListener();
}, 500);