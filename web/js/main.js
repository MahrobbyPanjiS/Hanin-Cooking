/* Modul ini menghubungkan interaksi, rendering, dan inisialisasi aplikasi. */

/* ==================== NOTIFIKASI STATUS PESANAN PELANGGAN ==================== */

const customerOrderStatusCache = new Map();
const customerNotifiedTransitionKeys = new Set();
let customerOrderEventsSeq = 0;
let customerRealtimeLoopRunning = false;
let customerRealtimeLastErrorAt = 0;
let pendingBackgroundRender = false;

function isUserActivelyTypingInForm() {
  if (typeof document === "undefined") return false;
  if (state.checkoutOpen || state.qrisModalOrder || state.paymentProofPreview || state.variantModal) {
    return true;
  }
  if (state.route === "customer" && state.activeTab === "profile" && state.profileAccountEditing) {
    return true;
  }
  if (state.route === "customer" && state.activeTab === "profile" && !state.user) {
    return true;
  }
  if (
    state.route === "admin" &&
    (state.editingMenu ||
      state.editingVoucher ||
      state.editingCustomerId ||
      state.isUploadingAsset ||
      state.isDeletingPaymentProofs)
  ) {
    return true;
  }
  const active = document.activeElement;
  const root = document.getElementById("app");
  if (!active || !active.tagName || !root || !root.contains(active)) return false;
  if (active.isContentEditable) return true;
  const tag = active.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (active.type || "text").toLowerCase();
    return !["checkbox", "radio", "button", "submit", "reset", "file"].includes(type);
  }
  return false;
}

function requestSafeRender() {
  if (isUserActivelyTypingInForm()) {
    pendingBackgroundRender = true;
    return;
  }
  pendingBackgroundRender = false;
  render();
}

function flushPendingBackgroundRender() {
  if (!pendingBackgroundRender || isUserActivelyTypingInForm()) return;
  pendingBackgroundRender = false;
  render();
}

function base64UrlToUint8Array(base64Url) {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function triggerCustomerDeviceFeedback(order) {
  const queueLabel = `#${String(order.queue_number).padStart(2, "0")}`;
  let message = "";

  if (order.order_status === "cooking") {
    message = `🍳 Pesanan ${queueLabel} sedang dimasak oleh dapur!`;
  } else if (order.order_status === "delivering") {
    message =
      order.order_mode === "pickup"
        ? `🛍️ Pesanan ${queueLabel} sudah siap diambil!`
        : `🛵 Pesanan ${queueLabel} sedang diantar ke alamatmu!`;
  } else if (order.order_status === "completed") {
    message = `✅ Pesanan ${queueLabel} sudah selesai. Selamat menikmati!`;
  } else if (order.order_status === "cancelled") {
    message = `❌ Pesanan ${queueLabel} dibatalkan.`;
  } else {
    return;
  }

  if (typeof playCustomerProcessingSound === "function") {
    playCustomerProcessingSound();
  }
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate([220, 100, 220, 100, 300]);
  }
  if (typeof showToast === "function") {
    showToast(message);
  }
}

function syncCustomerOrderSnapshots(orders, announceChanges = false) {
  if (!Array.isArray(orders)) return;
  for (const ord of orders) {
    if (!ord || !ord.id) continue;
    const prevStatus = customerOrderStatusCache.get(ord.id);
    if (prevStatus && prevStatus !== ord.order_status && announceChanges) {
      const transitionKey = `${ord.id}:${ord.order_status}`;
      if (!customerNotifiedTransitionKeys.has(transitionKey)) {
        customerNotifiedTransitionKeys.add(transitionKey);
        triggerCustomerDeviceFeedback(ord);
      }
    }
    customerOrderStatusCache.set(ord.id, ord.order_status);
  }
}

function isOrderOwnedByCurrentCustomer(order) {
  if (!order || !order.id) return false;
  if (typeof isStaffOrAdminAccount === "function" && isStaffOrAdminAccount()) {
    return true;
  }
  if (state.user && order.user_id && order.user_id === state.user.id) {
    return true;
  }
  if (Array.isArray(state.guestOrderIds) && state.guestOrderIds.includes(order.id)) {
    return true;
  }
  if (Array.isArray(state.orders) && state.orders.some((o) => o.id === order.id)) {
    return true;
  }
  return false;
}

async function subscribeCustomerPushNotifications(extraOrderIds = []) {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    typeof Notification === "undefined" ||
    Notification.permission !== "granted"
  ) {
    return false;
  }

  const keyRes = await apiFetch("/api/push/vapid-public-key");
  if (!keyRes || !keyRes.public_key) {
    throw new Error("Kunci publik Web Push belum tersedia.");
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(keyRes.public_key),
    });
  }

  const subJson = subscription.toJSON();
  if (!subJson || !subJson.endpoint || !subJson.keys) {
    throw new Error("Browser gagal menghasilkan token langganan push.");
  }

  const userId = state.user ? state.user.id : null;
  const candidateOrderIds = [
    ...(Array.isArray(extraOrderIds) ? extraOrderIds : []),
    ...(Array.isArray(state.guestOrderIds) ? state.guestOrderIds.slice(0, 5) : []),
    ...(Array.isArray(state.orders) ? state.orders.slice(0, 5).map((o) => o.id) : []),
  ].filter((id, idx, arr) => typeof id === "string" && id.trim() && arr.indexOf(id) === idx);

  if (!userId && candidateOrderIds.length === 0) {
    return true;
  }

  if (candidateOrderIds.length === 0) {
    await apiFetch("/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify({
        user_id: userId,
        order_id: null,
        endpoint: subJson.endpoint,
        keys: {
          p256dh: subJson.keys.p256dh,
          auth: subJson.keys.auth,
        },
      }),
    });
    return true;
  }

  for (const oid of candidateOrderIds.slice(0, 5)) {
    await apiFetch("/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify({
        user_id: userId,
        order_id: oid,
        endpoint: subJson.endpoint,
        keys: {
          p256dh: subJson.keys.p256dh,
          auth: subJson.keys.auth,
        },
      }),
    });
  }

  return true;
}

async function enableCustomerOrderNotifications(extraOrderIds = [], options = {}) {
  const silent = Boolean(options && options.silent);
  state.realtimeAlertEnabled = true;

  if (typeof playCustomerProcessingSound === "function" && !silent) {
    try {
      playCustomerProcessingSound();
    } catch {
      // Abaikan jika browser membatasi audio otomatis
    }
  }

  if (typeof Notification === "undefined") {
    if (!silent) showToast("Suara & getar real-time aktif di halaman ini.");
    render();
    return;
  }

  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }

  if (permission !== "granted") {
    if (!silent) {
      showToast("Izin notifikasi browser ditolak. Status pesanan tetap dipantau saat halaman terbuka.");
    }
    render();
    return;
  }

  try {
    await subscribeCustomerPushNotifications(extraOrderIds);
    if (!silent) {
      showToast("Notifikasi status pesanan (suara, getar & layar kunci) aktif!");
    }
  } catch (err) {
    console.warn("Web Push pelanggan belum aktif penuh:", err);
    if (!silent) {
      showToast("Notifikasi real-time aktif di halaman ini.");
    }
  }

  render();
}

function startCustomerOrderRealtimeLoop() {
  if (customerRealtimeLoopRunning) return;
  customerRealtimeLoopRunning = true;

  (async function pollLoop() {
    while (customerRealtimeLoopRunning) {
      if (state.route !== "customer" || document.hidden) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        continue;
      }

      try {
        const guestOrderIds = !state.user && Array.isArray(state.guestOrderIds)
          ? `&order_ids=${encodeURIComponent(state.guestOrderIds.join(","))}`
          : "";
        const res = await apiFetch(
          `/api/orders/events?last_seq=${encodeURIComponent(customerOrderEventsSeq)}${guestOrderIds}`
        );
        if (res && typeof res.current_seq === "number") {
          customerOrderEventsSeq = res.current_seq;
        }
        if (state.route !== "customer") continue;
        if (res && Array.isArray(res.events) && res.events.length > 0) {
          const isInternalStaff =
            typeof isStaffOrAdminAccount === "function" && isStaffOrAdminAccount();
          let hasChangedOrder = false;
          for (const ev of res.events) {
            if (!isOrderOwnedByCurrentCustomer(ev)) continue;
            const idx = state.orders.findIndex((o) => o.id === ev.id);
            if (idx >= 0) {
              if (JSON.stringify(state.orders[idx]) !== JSON.stringify(ev)) {
                state.orders[idx] = ev;
                hasChangedOrder = true;
              }
            } else {
              state.orders.unshift(ev);
              hasChangedOrder = true;
            }
          }
          if (hasChangedOrder) {
            syncCustomerOrderSnapshots(state.orders, !isInternalStaff);
            requestSafeRender();
          }
        }
      } catch (err) {
        if (Date.now() - customerRealtimeLastErrorAt >= 30000) {
          console.warn("Sinkronisasi order real-time gagal; akan dicoba kembali.", err);
          customerRealtimeLastErrorAt = Date.now();
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  })();
}

/* ==================== KONTROL CAROUSEL BANNER PROMO & EVENT ==================== */

window.__promoSlideIndex = 0;
window.__promoUserInteractedAt = 0;
let promoAutoSlideTimerId = null;

function getPromoSlideIntervalMs() {
  const raw = state.store && typeof state.store.promo_slide_interval_ms === "number"
    ? state.store.promo_slide_interval_ms
    : 4500;
  if (raw <= 0) return 0;
  return Math.min(60000, Math.max(1000, raw));
}

let promoLastAutoSlideAt = Date.now();

function restartPromoAutoSlideTimer() {
  if (promoAutoSlideTimerId !== null) {
    clearInterval(promoAutoSlideTimerId);
    promoAutoSlideTimerId = null;
  }

  promoLastAutoSlideAt = Date.now();

  promoAutoSlideTimerId = setInterval(() => {
    const now = Date.now();
    if (document.hidden) return;
    if (state.route !== "customer" || state.activeTab !== "profile") {
      promoLastAutoSlideAt = now;
      return;
    }

    const intervalMs = getPromoSlideIntervalMs();
    if (intervalMs <= 0) return;
    if (now - promoLastAutoSlideAt < intervalMs) return;
    if (now - (window.__promoUserInteractedAt || 0) < Math.max(3000, intervalMs)) return;

    const banners = typeof getActivePromoBanners === "function" ? getActivePromoBanners() : [];
    if (banners.length <= 1) return;

    promoLastAutoSlideAt = now;
    const nextIdx = (Number(window.__promoSlideIndex || 0) + 1) % banners.length;
    goToPromoSlide(nextIdx, true);
  }, 500);
}

window.restartPromoAutoSlideTimer = restartPromoAutoSlideTimer;

function updatePromoCarouselIndicators(activeIdx, totalSlides) {
  const dotsWrap = document.getElementById("promoCarouselDots");
  if (dotsWrap) {
    const dots = dotsWrap.querySelectorAll(".promo-dot");
    dots.forEach((dot, idx) => {
      if (idx === activeIdx) dot.classList.add("active");
      else dot.classList.remove("active");
    });
  }
  const counterEl = document.getElementById("promoSlideCounter");
  if (counterEl && totalSlides > 1) {
    counterEl.textContent = `${activeIdx + 1}/${totalSlides}`;
  }
}

function goToPromoSlide(targetIndex, isAuto = false) {
  const banners = typeof getActivePromoBanners === "function" ? getActivePromoBanners() : [];
  if (banners.length === 0) return;

  const safeIdx = ((targetIndex % banners.length) + banners.length) % banners.length;
  window.__promoSlideIndex = safeIdx;
  if (!isAuto) {
    window.__promoUserInteractedAt = Date.now();
  }

  const track = document.getElementById("promoCarouselTrack");
  if (track) {
    track.scrollTo({
      left: safeIdx * track.clientWidth,
      behavior: "smooth",
    });
  }
  updatePromoCarouselIndicators(safeIdx, banners.length);
}

function stepPromoSlide(delta) {
  const current = Number(window.__promoSlideIndex || 0);
  goToPromoSlide(current + delta, false);
}

function handlePromoCarouselScroll(track) {
  if (!track) return;
  const width = Math.max(1, track.clientWidth);
  const idx = Math.round(track.scrollLeft / width);
  const banners = typeof getActivePromoBanners === "function" ? getActivePromoBanners() : [];
  if (banners.length === 0) return;

  const safeIdx = Math.max(0, Math.min(banners.length - 1, idx));
  window.__promoSlideIndex = safeIdx;
  updatePromoCarouselIndicators(safeIdx, banners.length);
}

/* ==================== NAVIGASI DINAMIS (3 / 4 / 5 MENU) ==================== */

const NAV_ICONS = {
  home: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5" /><path d="M5 9.5V20h14V9.5" /><path d="M9.5 20v-6h5v6" /></svg>`,
  history: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="3" /><path d="M9 8h6" /><path d="M9 12h6" /><path d="M9 16h4" /></svg>`,
  dapur: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 13.87A4 4 0 0 1 7.41 6a5.11 5.11 0 0 1 1.05-1.54 5 5 0 0 1 7.08 0A5.11 5.11 0 0 1 16.59 6 4 4 0 0 1 18 13.87V21H6Z" /><line x1="6" y1="17" x2="18" y2="17" /></svg>`,
  admin: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /></svg>`,
  profile: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4.5 20c1.8-3.8 4.5-5.5 7.5-5.5s5.7 1.7 7.5 5.5" /></svg>`,
};

function getNavbarItemsForCurrentUser() {
  const role = state.user?.role || "customer";
  const items = [
    { key: "home", route: "customer", tab: "home", label: "Beranda", icon: NAV_ICONS.home },
    { key: "history", route: "customer", tab: "history", label: "History", icon: NAV_ICONS.history, hasDot: true },
  ];

  if (role === "staff" || role === "admin") {
    items.push({ key: "dapur", route: "dapur", tab: null, label: "Dapur", icon: NAV_ICONS.dapur });
  }

  if (role === "admin") {
    items.push({ key: "admin", route: "admin", tab: null, label: "Management", icon: NAV_ICONS.admin });
  }

  items.push({ key: "profile", route: "customer", tab: "profile", label: "Profile", icon: NAV_ICONS.profile });
  return items;
}

window.handleNavbarItemClick = (targetRoute, targetTab) => {
  const normalizedTab = targetTab && targetTab !== "null" ? targetTab : null;
  if (targetRoute === "customer") {
    const nextTab = normalizedTab || "home";
    if (state.route !== "customer") {
      navigateTo("customer", nextTab);
    } else {
      window.setActiveTab(nextTab);
    }
    return;
  }

  if (state.route !== targetRoute) {
    navigateTo(targetRoute);
  } else {
    render();
  }
};

function bindBottomNavDelegation(navMount) {
  if (!navMount || navMount.dataset.clickBound === "1") return;
  navMount.dataset.clickBound = "1";
  navMount.addEventListener("click", (event) => {
    const btn = event.target.closest(".glass-nav-tab");
    if (!btn) return;
    event.preventDefault();
    const route = btn.getAttribute("data-nav-route") || "customer";
    const tab = btn.getAttribute("data-nav-tab") || null;
    window.handleNavbarItemClick(route, tab);
  });
}

function syncPersistentBottomNav() {
  const navMount = document.getElementById("bottom-nav-mount");
  if (!navMount) return;

  bindBottomNavDelegation(navMount);

  const isUnauthorizedDapur =
    state.route === "dapur" &&
    (!state.user ||
      !state.user.session_token ||
      !["staff", "admin"].includes(state.user.role));
  const isUnauthorizedAdmin =
    state.route === "admin" &&
    (!state.user || !state.user.session_token || state.user.role !== "admin");

  if (
    isUnauthorizedDapur ||
    isUnauthorizedAdmin ||
    state.checkoutOpen ||
    state.qrisModalOrder ||
    state.paymentProofPreview ||
    state.variantModal
  ) {
    navMount.classList.add("hidden");
    return;
  }

  navMount.classList.remove("hidden");

  const navItems = getNavbarItemsForCurrentUser();
  const signature = navItems.map((it) => it.key).join("|");
  let navEl = navMount.querySelector(".glass-nav");

  if (!navEl || navMount.dataset.navSignature !== signature) {
    navMount.dataset.navSignature = signature;
    navMount.innerHTML = `
      <nav class="glass-nav" data-cols="${navItems.length}" style="--nav-cols: ${navItems.length};" aria-label="Navigasi utama">
        <div id="glassNavIndicator" class="glass-nav-indicator" aria-hidden="true"></div>
        ${navItems
          .map(
            (it) => `
              <button
                type="button"
                class="glass-nav-tab"
                data-nav-key="${it.key}"
                data-nav-route="${it.route}"
                data-nav-tab="${it.tab || ""}"
              >
                ${it.hasDot ? `<span id="navHistoryDot" class="nav-badge-dot hidden" aria-label="Pesanan aktif"></span>` : ""}
                ${it.icon}
                <span>${it.label}</span>
              </button>
            `
          )
          .join("")}
      </nav>
    `;
    navEl = navMount.querySelector(".glass-nav");
  }

  const activeKey =
    state.route === "dapur"
      ? "dapur"
      : state.route === "admin"
      ? "admin"
      : state.activeTab || "home";

  const activeIdx = Math.max(
    0,
    navItems.findIndex((it) => it.key === activeKey)
  );

  const indicator = document.getElementById("glassNavIndicator");
  if (indicator) {
    indicator.style.transform = `translateX(${activeIdx * 100}%)`;
  }

  const buttons = navMount.querySelectorAll(".glass-nav-tab");
  buttons.forEach((btn) => {
    if (btn.getAttribute("data-nav-key") === activeKey) {
      btn.classList.add("active");
    } else {
      btn.classList.remove("active");
    }
  });

  const activeOrderCount = state.orders.filter((o) =>
    ["queued", "cooking", "delivering"].includes(o.order_status)
  ).length;
  const dot = document.getElementById("navHistoryDot");
  if (dot) {
    if (activeOrderCount > 0) {
      dot.classList.remove("hidden");
    } else {
      dot.classList.add("hidden");
    }
  }
}

/* ==================== STATUS APLIKASI & RENDER UTAMA ==================== */

window.setActiveTab = (tab) => {
  state.activeTab = tab;
  render();
  if (tab === "history") {
    const isInternalStaff =
      typeof isStaffOrAdminAccount === "function" && isStaffOrAdminAccount();
    const previousOrders = JSON.stringify(state.orders);
    fetchCustomerOrders()
      .then(() => {
        if (state.route !== "customer" || state.activeTab !== "history") return;
        syncCustomerOrderSnapshots(state.orders, !isInternalStaff);
        if (previousOrders !== JSON.stringify(state.orders)) {
          requestSafeRender();
        }
      })
      .catch((err) => console.error("Gagal memperbarui riwayat pesanan:", err));
  }
};

window.setStaffHistoryRangePreset = async (preset) => {
  state.staffHistoryRangePreset = preset;
  render();
  await fetchCustomerOrders();
  render();
};

window.setStaffHistoryCustomDaysInput = (val) => {
  const parsed = Math.floor(Number(val));
  if (!Number.isNaN(parsed) && parsed >= 1) {
    state.staffHistoryCustomDays = Math.min(3650, parsed);
  }
};

window.applyStaffHistoryCustomDays = async (overrideDays = null) => {
  const inputEl = document.getElementById("staffHistoryCustomDaysInput");
  const rawVal = overrideDays !== null ? overrideDays : inputEl ? inputEl.value : state.staffHistoryCustomDays;
  const normalizedDays = Math.max(1, Math.min(3650, Math.floor(Number(rawVal) || 1)));
  state.staffHistoryRangePreset = "custom";
  state.staffHistoryCustomDays = normalizedDays;
  render();
  await fetchCustomerOrders();
  render();
};

window.setStaffHistoryStatusFilter = (statusFilter) => {
  state.staffHistoryStatusFilter = statusFilter;
  render();
};

window.setStaffHistorySearchQuery = (val) => {
  state.staffHistorySearchQuery = val;
  render();
};

window.setAuthTab = (tab) => {
  state.authTab = tab;
  render();
};

window.setAdminTab = async (tab) => {
  state.adminTab = tab;
  render();
  if (tab === "qris-storage" && typeof fetchAdminPaymentProofs === "function") {
    await fetchAdminPaymentProofs();
    render();
  }
};

window.setOrderMode = (mode) => {
  state.orderMode = mode;
  localStorage.setItem(STORAGE_KEYS.ORDER_MODE, mode);
  render();
};

window.setSelectedCategory = (cat) => {
  state.selectedCategory = cat;
  render();
};

window.setSearchQuery = (val) => {
  state.searchQuery = val;
  render();
};

window.setCheckoutAddress = (addr) => {
  state.checkoutAddress = addr;
};

window.setCheckoutPaymentMethod = (method) => {
  state.checkoutPaymentMethod = method;
  const { total } = getCartTotals();
  if (method === "cash" && state.checkoutCashMode === "exact") {
    state.checkoutCashAmount = total;
  }
  render();
};

window.setCheckoutCashExact = () => {
  const { total } = getCartTotals();
  state.checkoutCashMode = "exact";
  state.checkoutCashAmount = total;
  render();
};

window.setCheckoutCashCustom = (amount, shouldRender = true) => {
  const numAmount = Math.max(0, Number(amount || 0));
  state.checkoutCashMode = "custom";
  state.checkoutCashAmount = numAmount;
  if (shouldRender) {
    render();
    return;
  }
  const { total } = getCartTotals();
  const changeEl = document.getElementById("checkoutCashChangeValue");
  if (changeEl) {
    const isEnough = numAmount >= total;
    const diff = Math.max(0, numAmount - total);
    changeEl.style.color = isEnough ? "var(--success)" : "var(--danger)";
    changeEl.textContent = isEnough ? formatRupiah(diff) : "Nominal kurang";
  }
  document.querySelectorAll(".cash-pill-btn").forEach((btn) => {
    const pillVal = Number(btn.getAttribute("data-cash-val") || -1);
    if (pillVal === numAmount) {
      btn.classList.add("active");
    } else {
      btn.classList.remove("active");
    }
  });
};

window.openQrisForOrder = async (orderId) => {
  const ord =
    state.orders.find((o) => o.id === orderId) ||
    state.kitchenOrders.find((o) => o.id === orderId);
  if (ord) {
    state.qrisModalOrder = ord;
    render();
    if (ord.payment_proof_file && typeof ensureOrderPaymentProofUrl === "function") {
      await ensureOrderPaymentProofUrl(orderId, ord.payment_proof_file);
    } else if (typeof fetchOrderPaymentProof === "function") {
      await fetchOrderPaymentProof(orderId);
      if (state.qrisModalOrder && state.qrisModalOrder.id === orderId) {
        render();
      }
    }
  }
};

window.closeQrisModal = () => {
  state.qrisModalOrder = null;
  render();
};

window.openPaymentProofModal = async (orderId, meta = {}) => {
  const foundOrder =
    state.orders.find((o) => o.id === orderId) ||
    state.kitchenOrders.find((o) => o.id === orderId) ||
    null;
  const cached = orderId && state.paymentProofCache ? state.paymentProofCache[orderId] : null;
  const initialImageUrl =
    (meta.imageUrl || "").trim() ||
    getOrderPaymentProofUrl(foundOrder) ||
    (cached && cached.image_url) ||
    "";

  state.paymentProofPreviewOrder = foundOrder;
  state.paymentProofPreview = {
    orderId: orderId || "",
    queueNumber: meta.queueNumber ?? foundOrder?.queue_number ?? null,
    shortCode: meta.shortCode || getShortOrderCode(orderId),
    customerName: meta.customerName || foundOrder?.customer_name || "",
    totalAmount: meta.totalAmount ?? foundOrder?.total_amount ?? null,
    imageUrl: initialImageUrl,
    uploadedAt: meta.uploadedAt || foundOrder?.payment_proof_uploaded_at || cached?.uploaded_at || "",
    fileSizeBytes: meta.fileSizeBytes ?? cached?.file_size_bytes ?? null,
    paymentStatus: meta.paymentStatus || foundOrder?.payment_status || cached?.payment_status || "",
    paymentConfirmedBy:
      meta.paymentConfirmedBy || foundOrder?.payment_confirmed_by || cached?.payment_confirmed_by || "",
    canUpload: Boolean(meta.canUpload),
    loading: Boolean(
      orderId &&
        !initialImageUrl &&
        (foundOrder?.payment_proof_file || typeof fetchOrderPaymentProof === "function")
    ),
  };
  render();

  if (
    orderId &&
    foundOrder &&
    foundOrder.payment_proof_file &&
    typeof ensureOrderPaymentProofUrl === "function"
  ) {
    const blobUrl = await ensureOrderPaymentProofUrl(orderId, foundOrder.payment_proof_file);
    if (state.paymentProofPreview && state.paymentProofPreview.orderId === orderId) {
      state.paymentProofPreview = {
        ...state.paymentProofPreview,
        imageUrl: blobUrl || state.paymentProofPreview.imageUrl || "",
        loading: false,
      };
      render();
    }
  } else if (orderId && typeof fetchOrderPaymentProof === "function") {
    const info = await fetchOrderPaymentProof(orderId);
    if (state.paymentProofPreview && state.paymentProofPreview.orderId === orderId) {
      state.paymentProofPreview = {
        ...state.paymentProofPreview,
        imageUrl: (info && info.image_url) || state.paymentProofPreview.imageUrl || "",
        uploadedAt: (info && info.uploaded_at) || state.paymentProofPreview.uploadedAt || "",
        fileSizeBytes:
          info && typeof info.file_size_bytes === "number"
            ? info.file_size_bytes
            : state.paymentProofPreview.fileSizeBytes,
        paymentStatus: (info && info.payment_status) || state.paymentProofPreview.paymentStatus,
        paymentConfirmedBy:
          (info && info.payment_confirmed_by) || state.paymentProofPreview.paymentConfirmedBy,
        loading: false,
      };
      render();
    }
  }
};

window.closePaymentProofModal = () => {
  state.paymentProofPreview = null;
  state.paymentProofPreviewOrder = null;
  render();
};

window.startEditMenu = async (menuId) => {
  if (typeof cleanupPendingUploadedAssets === "function") {
    await cleanupPendingUploadedAssets([]);
  }
  state.editingMenu = state.menus.find((m) => m.id === menuId) || null;
  state.menuImageDraft = state.editingMenu ? state.editingMenu.image_url : "";
  if (typeof parseMenuVariantsDraft === "function") {
    state.menuVariantsDraft = parseMenuVariantsDraft(state.editingMenu);
  } else {
    state.menuVariantsDraft = [];
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
  render();
};

window.cancelEditMenu = async () => {
  if (typeof cleanupPendingUploadedAssets === "function") {
    await cleanupPendingUploadedAssets([]);
  }
  state.editingMenu = null;
  state.menuImageDraft = "";
  state.menuVariantsDraft = [];
  render();
};

window.startEditVoucher = (voucherId) => {
  state.editingVoucher = state.vouchersList.find((v) => v.id === voucherId) || null;
  window.scrollTo({ top: 0, behavior: "smooth" });
  render();
};

window.cancelEditVoucher = () => {
  state.editingVoucher = null;
  render();
};

window.toggleCustomerDetail = (custId) => {
  state.selectedCustomerId = state.selectedCustomerId === custId ? null : custId;
  render();
};

window.toggleEditCustomer = (custId) => {
  state.editingCustomerId = state.editingCustomerId === custId ? null : custId;
  render();
};

const baseHandleLogout = typeof handleLogout === "function" ? handleLogout : null;
window.handleLogout = async (...args) => {
  if (typeof setKeepScreenAwake === "function") {
    await setKeepScreenAwake(false, { silent: true });
  }
  if (baseHandleLogout) {
    return baseHandleLogout(...args);
  }
};

window.openCheckout = openCheckout;
window.closeCheckout = closeCheckout;
window.updateCartQty = updateCartQty;
window.updateCartItemQty = updateCartItemQty;
window.updateCartNote = updateCartNote;
window.openVariantModal = openVariantModal;
window.closeVariantModal = closeVariantModal;
window.selectVariantOption = selectVariantOption;
window.adjustVariantModalQty = adjustVariantModalQty;
window.confirmVariantModal = confirmVariantModal;
window.applyVoucherCode = applyVoucherCode;
window.removeAppliedVoucher = removeAppliedVoucher;
window.toggleVoucherChecklistCode = toggleVoucherChecklistCode;
window.reorderFromHistory = reorderFromHistory;
window.handleCheckoutSubmit = handleCheckoutSubmit;
window.downloadQrisImage = downloadQrisImage;
window.handleQrisProofFileChange = handleQrisProofFileChange;
window.openPaymentProofPreview = openPaymentProofPreview;
window.closePaymentProofPreview = closePaymentProofPreview;
window.handleAuthSubmit = handleAuthSubmit;
window.handleProfileUpdate = handleProfileUpdate;
window.handleClaimStampVoucher = handleClaimStampVoucher;
window.changeOrderStatus = changeOrderStatus;
window.handleDeleteSingleOrder = handleDeleteSingleOrder;
window.handleDeleteAllOrders = handleDeleteAllOrders;
window.handleMenuFileSelected = handleMenuFileSelected;
window.handleClearMenuImageDraft = handleClearMenuImageDraft;
window.addMenuVariantGroupDraft = addMenuVariantGroupDraft;
window.removeMenuVariantGroupDraft = removeMenuVariantGroupDraft;
window.updateMenuVariantGroupField = updateMenuVariantGroupField;
window.addMenuVariantOptionDraft = addMenuVariantOptionDraft;
window.removeMenuVariantOptionDraft = removeMenuVariantOptionDraft;
window.updateMenuVariantOptionField = updateMenuVariantOptionField;
window.setStoreDraftValue = setStoreDraftValue;
window.clearStoreAssetDraft = clearStoreAssetDraft;
window.handleHeaderLogoFileSelected = handleHeaderLogoFileSelected;
window.handleHeaderBannerFileSelected = handleHeaderBannerFileSelected;
window.handleAppIconFileSelected = handleAppIconFileSelected;
window.handleNotifIconFileSelected = handleNotifIconFileSelected;
window.handleOgImageFileSelected = handleOgImageFileSelected;
window.handleQrisFileSelected = handleQrisFileSelected;
window.handleClearQrisDraft = handleClearQrisDraft;
window.handleStampStickerFileSelected = handleStampStickerFileSelected;
window.handleClearStampStickerDraft = handleClearStampStickerDraft;
window.handleNotifAudioSelected = handleNotifAudioSelected;
window.handleCustomerNotifAudioSelected = handleCustomerNotifAudioSelected;
window.handlePromoBannerFileSelected = handlePromoBannerFileSelected;
window.setPromoSlideIntervalSecDraft = setPromoSlideIntervalSecDraft;
window.updatePromoBannerField = updatePromoBannerField;
window.movePromoBanner = movePromoBanner;
window.removePromoBanner = removePromoBanner;
window.goToPromoSlide = goToPromoSlide;
window.stepPromoSlide = stepPromoSlide;
window.handlePromoCarouselScroll = handlePromoCarouselScroll;
window.handleStoreUpdate = handleStoreUpdate;
window.handleMenuSave = handleMenuSave;
window.handleDeleteMenu = handleDeleteMenu;
window.handleVoucherSave = handleVoucherSave;
window.handleDeleteVoucher = handleDeleteVoucher;
window.handleAdminUpdateCustomer = handleAdminUpdateCustomer;
window.handleAdminDeleteCustomer = handleAdminDeleteCustomer;
window.handleCreateStaff = handleCreateStaff;
window.handleDeleteStaff = handleDeleteStaff;
window.navigateTo = navigateTo;
window.refreshRouteData = refreshRouteData;
window.playOrderSound = playOrderSound;
window.requestBrowserNotification = requestBrowserNotification;
window.enableCustomerOrderNotifications = enableCustomerOrderNotifications;
window.subscribeCustomerPushNotifications = subscribeCustomerPushNotifications;
window.toggleKeepScreenAwake = toggleKeepScreenAwake;
window.setKeepScreenAwake = setKeepScreenAwake;

if (typeof handlePaymentProofFileSelected === "function") {
  window.handlePaymentProofFileSelected = handlePaymentProofFileSelected;
}
if (typeof handleDeleteSinglePaymentProof === "function") {
  window.handleDeleteSinglePaymentProof = handleDeleteSinglePaymentProof;
}
if (typeof handleDeleteAllPaymentProofs === "function") {
  window.handleDeleteAllPaymentProofs = handleDeleteAllPaymentProofs;
}
if (typeof selectMenuVariantOption === "function") {
  window.selectMenuVariantOption = selectMenuVariantOption;
}

/* ==================== RENDER AMAN (JAGA SCROLL & FOKUS) ==================== */

let lastRenderViewKey = "";

function captureUiState(root) {
  const viewKey = `${state.route}|${state.activeTab}|${state.adminTab}`;
  const scrollers = [];
  root.querySelectorAll(".modal-backdrop, .bottom-sheet").forEach((el, idx) => {
    scrollers.push({ idx, cls: el.className, top: el.scrollTop });
  });

  let focus = null;
  const active = document.activeElement;
  if (active && root.contains(active) && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) {
    const fields = Array.from(root.querySelectorAll("input, textarea, select"));
    const index = fields.indexOf(active);
    if (index >= 0) {
      let start = null;
      let end = null;
      try {
        start = active.selectionStart;
        end = active.selectionEnd;
      } catch {
        // Beberapa tipe input tidak mendukung selection.
      }
      focus = {
        id: active.id || "",
        index,
        tag: active.tagName,
        name: active.name || "",
        start,
        end,
      };
    }
  }

  return { viewKey, windowY: window.scrollY, scrollers, focus };
}

function restoreUiState(root, snap) {
  if (!snap) return;
  const sameView = snap.viewKey === lastRenderViewKey;

  if (sameView) {
    snap.scrollers.forEach((s) => {
      const nodes = root.querySelectorAll(".modal-backdrop, .bottom-sheet");
      const el = nodes[s.idx];
      if (el && el.className === s.cls) el.scrollTop = s.top;
    });
    if (Math.abs(window.scrollY - snap.windowY) > 1) {
      window.scrollTo({ top: snap.windowY, behavior: "instant" });
    }
  }

  if (sameView && snap.focus) {
    const fields = root.querySelectorAll("input, textarea, select");
    const identified = snap.focus.id ? document.getElementById(snap.focus.id) : null;
    const el =
      identified && root.contains(identified)
        ? identified
        : fields[snap.focus.index];
    if (el && el.tagName === snap.focus.tag && (el.name || "") === snap.focus.name) {
      try {
        el.focus({ preventScroll: true });
        if (snap.focus.start !== null && typeof el.setSelectionRange === "function") {
          el.setSelectionRange(snap.focus.start, snap.focus.end);
        }
      } catch {
        // Abaikan jika elemen tidak bisa difokuskan ulang.
      }
    }
  }
}

function render() {
  const root = document.getElementById("app");
  if (!root) return;

  pendingBackgroundRender = false;
  const snap = captureUiState(root);
  renderCore();
  restoreUiState(root, snap);
  lastRenderViewKey = snap.viewKey;
}

function renderCore() {
  const root = document.getElementById("app");
  if (!root) return;

  syncPersistentBottomNav();

  if (
    typeof isInternalStaffOrAdmin === "function" &&
    !isInternalStaffOrAdmin() &&
    (state.wakeLockSentinel || state.wakeLockActive) &&
    typeof releaseScreenWakeLock === "function"
  ) {
    releaseScreenWakeLock();
  }

  const globalProofModalHtml =
    typeof renderPaymentProofPreviewModal === "function" ? renderPaymentProofPreviewModal() : "";

  if (state.route === "dapur") {
    root.className = "app-shell staff-mode";
    root.innerHTML = `${renderKitchenView()}${globalProofModalHtml}`;
    return;
  }

  if (state.route === "admin") {
    root.className = "app-shell staff-mode";
    root.innerHTML = `${renderAdminView()}${globalProofModalHtml}`;
    if (typeof runAdminFinanceRollAnimation === "function") {
      runAdminFinanceRollAnimation();
    }
    return;
  }

  root.className = "app-shell";
  const { count, total } = getCartTotals();

  let tabContent = "";
  if (state.activeTab === "home") tabContent = renderCustomerHome();
  else if (state.activeTab === "history") tabContent = renderCustomerHistory();
  else tabContent = renderCustomerProfile();

  const variantModalHtml =
    typeof renderVariantPickerModal === "function" ? renderVariantPickerModal() : "";

  root.innerHTML = `
    ${tabContent}

    ${
      state.activeTab === "home" && count > 0
        ? `
          <div id="floatingCartBar" class="floating-cart" onclick="openCheckout()">
            <span id="cartPlusOneCue" class="cart-plus-one" aria-hidden="true"></span>
            <div class="cart-summary-left">
              <span class="cart-count-label">
                <span class="cart-live-dot" aria-hidden="true"></span>
                <span>${count} Item di Keranjang</span>
              </span>
              <span class="cart-total-label">${formatRupiah(total)}</span>
            </div>
            <div class="cart-cta">
              <span class="cart-cta-icon" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="9" cy="21" r="1" />
                  <circle cx="20" cy="21" r="1" />
                  <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                </svg>
              </span>
              <span>Pesan Sekarang</span>
            </div>
          </div>
        `
        : ""
    }

    ${variantModalHtml}${renderCheckoutModal()}${renderQrisPopupModal()}${globalProofModalHtml}
  `;

  if (window.__cartJustAdded && Date.now() - window.__cartJustAdded.at < 300) {
    const addedDelta = window.__cartJustAdded.delta || 1;
    window.__cartJustAdded = null;
    const cartBar = document.getElementById("floatingCartBar");
    const plusCue = document.getElementById("cartPlusOneCue");
    if (cartBar) {
      cartBar.classList.remove("is-bumping");
      void cartBar.offsetWidth;
      cartBar.classList.add("is-bumping");
      if (plusCue) {
        plusCue.textContent = `+${addedDelta}`;
        plusCue.classList.remove("show");
        void plusCue.offsetWidth;
        plusCue.classList.add("show");
      }
      setTimeout(() => {
        const activeBar = document.getElementById("floatingCartBar");
        if (activeBar) activeBar.classList.remove("is-bumping");
      }, 650);
    }
  }

  if (state.activeTab === "profile" && window.__promoSlideIndex > 0) {
    const promoTrack = document.getElementById("promoCarouselTrack");
    if (promoTrack) {
      promoTrack.style.scrollBehavior = "auto";
      promoTrack.scrollLeft = window.__promoSlideIndex * promoTrack.clientWidth;
      promoTrack.style.scrollBehavior = "smooth";
    }
  }
}

let routeRefreshTimerId = null;
let routeRefreshInFlight = false;

async function refreshVisibleRoute() {
  if (routeRefreshInFlight || document.hidden) return;
  routeRefreshInFlight = true;
  const route = state.route;
  const adminTab = state.adminTab;

  try {
    if (route === "dapur") {
      const previousData = JSON.stringify([state.kitchenOrders, state.store]);
      await fetchKitchenData();
      const currentData = JSON.stringify([state.kitchenOrders, state.store]);
      if (
        state.route === route &&
        previousData !== currentData
      ) {
        requestSafeRender();
      }
    } else if (route === "admin" && adminTab === "orders") {
      const previousOrders = JSON.stringify(state.orders);
      await fetchAdminData();
      if (
        state.route === route &&
        state.adminTab === adminTab &&
        previousOrders !== JSON.stringify(state.orders)
      ) {
        requestSafeRender();
      }
    }
  } catch (err) {
    console.error("Gagal memperbarui tampilan secara berkala:", err);
  } finally {
    routeRefreshInFlight = false;
  }
}

function scheduleRouteRefresh() {
  if (routeRefreshTimerId !== null) clearTimeout(routeRefreshTimerId);
  routeRefreshTimerId = setTimeout(async () => {
    routeRefreshTimerId = null;
    await refreshVisibleRoute();
    scheduleRouteRefresh();
  }, 5000);
}

(async function initApp() {
  const initialParams = new URLSearchParams(window.location.search);
  const requestedTab = initialParams.get("tab");
  if (requestedTab === "history" || requestedTab === "profile" || requestedTab === "home") {
    state.activeTab = requestedTab;
  }

  bindBottomNavDelegation(document.getElementById("bottom-nav-mount"));
  document.addEventListener("focusout", () => {
    setTimeout(flushPendingBackgroundRender, 0);
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && typeof syncScreenWakeLockState === "function") {
      syncScreenWakeLockState();
    }
  });

  const handleWakeLockGestureRetry = () => {
    if (
      state.keepScreenAwake &&
      !state.wakeLockActive &&
      typeof isInternalStaffOrAdmin === "function" &&
      isInternalStaffOrAdmin() &&
      typeof syncScreenWakeLockState === "function"
    ) {
      syncScreenWakeLockState();
    }
  };
  document.addEventListener("pointerdown", handleWakeLockGestureRetry, { passive: true });
  document.addEventListener("keydown", handleWakeLockGestureRetry, { passive: true });

  let serviceWorkerRegistration = null;
  if ("serviceWorker" in navigator) {
    serviceWorkerRegistration = navigator.serviceWorker.register("/sw.js").catch((err) => {
      console.error("Gagal mendaftarkan Service Worker:", err);
      return null;
    });
  }

  await refreshRouteData();
  if (typeof syncScreenWakeLockState === "function") {
    await syncScreenWakeLockState();
    render();
  }
  if (typeof syncBrandMetadataToDocument === "function") {
    syncBrandMetadataToDocument();
  }
  syncCustomerOrderSnapshots(state.orders, false);
  startCustomerOrderRealtimeLoop();
  restartPromoAutoSlideTimer();

  if (serviceWorkerRegistration && typeof Notification !== "undefined" && Notification.permission === "granted") {
    serviceWorkerRegistration
      .then((registration) => {
        if (!registration) return;
        if (state.user && ["staff", "admin"].includes(state.user.role)) {
          return subscribeStaffPushNotifications();
        }
        return subscribeCustomerPushNotifications();
      })
      .catch((err) => console.error("Web Push belum tersambung:", err));
  }

  scheduleRouteRefresh();
})();