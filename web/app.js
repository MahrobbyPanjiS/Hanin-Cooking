/**
 * Hanin Cooking PWA Frontend Application
 * Mendukung 4 Role: Guest, Customer (Member), Karyawan (/dapur), dan Admin (/admin).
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
};

const state = {
  route: resolveRoute(),
  activeTab: "home", // 'home' | 'history' | 'profile'
  authTab: "login", // 'login' | 'register'
  adminTab: "orders", // 'orders' | 'menus' | 'staff' | 'store'
  store: { is_open: true, announcement: "Memuat info toko..." },
  menus: [],
  selectedCategory: "Semua",
  searchQuery: "",
  orderMode: localStorage.getItem(STORAGE_KEYS.ORDER_MODE) || "delivery",
  cart: loadJson(STORAGE_KEYS.CART, {}),
  user: loadJson(STORAGE_KEYS.USER, null),
  guestOrderIds: loadJson(STORAGE_KEYS.GUEST_ORDERS, []),
  orders: [],
  kitchenOrders: [],
  lastMaxQueue: 0,
  finance: { total_orders: 0, completed_orders: 0, gross_revenue: 0, total_cost: 0, net_profit: 0 },
  staffList: [],
  checkoutOpen: false,
  editingMenu: null,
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

function navigateTo(targetRoute) {
  const pathMap = {
    customer: "/",
    dapur: "/dapur",
    admin: "/admin",
  };
  const nextPath = pathMap[targetRoute] || "/";
  window.history.pushState({}, "", nextPath);
  state.route = targetRoute;
  refreshRouteData();
  render();
}

window.addEventListener("popstate", () => {
  state.route = resolveRoute();
  refreshRouteData();
  render();
});

function formatRupiah(amount) {
  return "Rp " + Number(amount || 0).toLocaleString("id-ID");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

let toastTimer = null;
function showToast(message) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
}

function playOrderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.18, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.36);
    });
  } catch {
    // Abaikan jika browser memblokir audio sebelum interaksi pertama
  }
}

async function apiFetch(endpoint, options = {}) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Terjadi kesalahan pada server");
  }
  return data;
}

/* ==================== SINKRONISASI DATA ==================== */

async function fetchStoreAndMenus() {
  try {
    const [storeData, menusData] = await Promise.all([
      apiFetch("/api/store"),
      apiFetch("/api/menus"),
    ]);
    state.store = storeData;
    state.menus = menusData;
  } catch (err) {
    console.error("Gagal memuat menu:", err);
  }
}

async function fetchCustomerOrders() {
  try {
    if (state.user && state.user.id) {
      const [ordersData, profileData] = await Promise.all([
        apiFetch(`/api/orders?user_id=${encodeURIComponent(state.user.id)}`),
        apiFetch(`/api/users/${encodeURIComponent(state.user.id)}`),
      ]);
      state.orders = ordersData;
      state.user = profileData;
      saveJson(STORAGE_KEYS.USER, profileData);
    } else if (state.guestOrderIds.length > 0) {
      const idsParam = state.guestOrderIds.join(",");
      state.orders = await apiFetch(`/api/orders?ids=${encodeURIComponent(idsParam)}`);
    } else {
      state.orders = [];
    }
  } catch (err) {
    console.error("Gagal memuat riwayat:", err);
  }
}

async function fetchKitchenData() {
  try {
    const orders = await apiFetch("/api/orders?active_only=true");
    const maxQueue = orders.reduce((max, o) => Math.max(max, o.queue_number || 0), 0);
    if (state.lastMaxQueue > 0 && maxQueue > state.lastMaxQueue) {
      playOrderChime();
      showToast(`Pesanan baru masuk! Antrean #${String(maxQueue).padStart(2, "0")}`);
    }
    state.lastMaxQueue = Math.max(state.lastMaxQueue, maxQueue);
    state.kitchenOrders = orders;
  } catch (err) {
    console.error("Gagal memuat antrean dapur:", err);
  }
}

async function fetchAdminData() {
  try {
    const [finance, orders, staff, menus, store] = await Promise.all([
      apiFetch("/api/admin/finance"),
      apiFetch("/api/orders"),
      apiFetch("/api/admin/staff"),
      apiFetch("/api/menus"),
      apiFetch("/api/store"),
    ]);
    state.finance = finance;
    state.orders = orders;
    state.staffList = staff;
    state.menus = menus;
    state.store = store;
  } catch (err) {
    console.error("Gagal memuat data admin:", err);
  }
}

async function refreshRouteData() {
  if (state.route === "customer") {
    await fetchStoreAndMenus();
    await fetchCustomerOrders();
  } else if (state.route === "dapur") {
    await fetchKitchenData();
  } else if (state.route === "admin") {
    await fetchAdminData();
  }
  render();
}

/* ==================== LOGIKA KERANJANG & CHECKOUT ==================== */

function getCartEntries() {
  return Object.values(state.cart).filter((entry) => entry && entry.quantity > 0);
}

function getCartTotals() {
  const entries = getCartEntries();
  return entries.reduce(
    (acc, item) => {
      acc.count += item.quantity;
      acc.total += item.menu.price * item.quantity;
      return acc;
    },
    { count: 0, total: 0 }
  );
}

function updateCartQty(menuId, delta) {
  const menu = state.menus.find((m) => m.id === menuId);
  if (!menu) return;

  const current = state.cart[menuId] || { menu, quantity: 0, item_notes: "" };
  const nextQty = current.quantity + delta;

  if (nextQty <= 0) {
    delete state.cart[menuId];
  } else {
    if (nextQty > menu.daily_quota) {
      showToast(`Maksimal sisa kuota ${menu.daily_quota} porsi`);
      return;
    }
    state.cart[menuId] = {
      menu,
      quantity: nextQty,
      item_notes: current.item_notes || "",
    };
  }
  saveJson(STORAGE_KEYS.CART, state.cart);
  render();
}

function updateCartNote(menuId, noteText) {
  if (state.cart[menuId]) {
    state.cart[menuId].item_notes = noteText;
    saveJson(STORAGE_KEYS.CART, state.cart);
  }
}

function reorderFromHistory(orderId) {
  const targetOrder = state.orders.find((o) => o.id === orderId);
  if (!targetOrder) return;

  let addedAny = false;
  targetOrder.items.forEach((it) => {
    const liveMenu = state.menus.find((m) => m.id === it.menu_id);
    if (liveMenu && liveMenu.is_available && liveMenu.daily_quota > 0) {
      const safeQty = Math.min(it.quantity, liveMenu.daily_quota);
      state.cart[liveMenu.id] = {
        menu: liveMenu,
        quantity: safeQty,
        item_notes: it.item_notes || "",
      };
      addedAny = true;
    }
  });

  if (addedAny) {
    saveJson(STORAGE_KEYS.CART, state.cart);
    state.activeTab = "home";
    state.checkoutOpen = true;
    showToast("Menu dimasukkan kembali ke keranjang!");
    render();
  } else {
    showToast("Maaf, stok menu pada pesanan ini sedang habis.");
  }
}

async function handleCheckoutSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const customerName = form.customer_name.value.trim();
  const customerPhone = form.customer_phone.value.trim();
  const deliveryLocation = form.delivery_location.value.trim();
  const paymentMethod = form.payment_method.value;
  const notes = form.notes.value.trim();

  const entries = getCartEntries();
  if (entries.length === 0) {
    showToast("Keranjang masih kosong");
    return;
  }

  const submitBtn = form.querySelector("button[type='submit']");
  submitBtn.disabled = true;
  submitBtn.textContent = "Memproses Pesanan...";

  try {
    const createdOrder = await apiFetch("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        user_id: state.user ? state.user.id : null,
        customer_name: customerName,
        customer_phone: customerPhone,
        delivery_location: deliveryLocation,
        order_mode: state.orderMode,
        payment_method: paymentMethod,
        notes,
        items: entries.map((e) => ({
          menu_id: e.menu.id,
          quantity: e.quantity,
          item_notes: e.item_notes || "",
        })),
      }),
    });

    // Simpan ID pesanan untuk riwayat Guest
    if (!state.user) {
      state.guestOrderIds = [createdOrder.id, ...state.guestOrderIds].slice(0, 30);
      saveJson(STORAGE_KEYS.GUEST_ORDERS, state.guestOrderIds);
    }

    // Kosongkan keranjang dan pindah ke tab History
    state.cart = {};
    saveJson(STORAGE_KEYS.CART, state.cart);
    state.checkoutOpen = false;
    state.activeTab = "history";

    showToast(`Pesanan terkirim! Nomor Antrean #${String(createdOrder.queue_number).padStart(2, "0")}`);
    await refreshRouteData();
  } catch (err) {
    showToast(err.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Kirim Pesanan Sekarang";
  }
}

/* ==================== LOGIKA AUTH & PROFILE ==================== */

async function handleAuthSubmit(event, mode) {
  event.preventDefault();
  const form = event.target;
  try {
    if (mode === "register") {
      const user = await apiFetch("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.value,
          phone: form.phone.value,
          pin: form.pin.value,
          default_address: form.default_address.value,
        }),
      });
      state.user = user;
      saveJson(STORAGE_KEYS.USER, user);
      showToast(`Selamat bergabung, ${user.name}!`);
    } else {
      const user = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          phone: form.phone.value,
          pin: form.pin.value,
        }),
      });
      state.user = user;
      saveJson(STORAGE_KEYS.USER, user);
      showToast(`Halo kembali, ${user.name}!`);
    }
    await refreshRouteData();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleProfileUpdate(event) {
  event.preventDefault();
  if (!state.user) return;
  const form = event.target;
  try {
    const updated = await apiFetch(`/api/users/${encodeURIComponent(state.user.id)}`, {
      method: "PUT",
      body: JSON.stringify({
        name: form.name.value,
        default_address: form.default_address.value,
        pin: form.new_pin.value || null,
      }),
    });
    state.user = updated;
    saveJson(STORAGE_KEYS.USER, updated);
    form.new_pin.value = "";
    showToast("Profil dan titik antar tersimpan!");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

function handleLogout() {
  state.user = null;
  localStorage.removeItem(STORAGE_KEYS.USER);
  state.orders = [];
  showToast("Berhasil keluar dari akun");
  refreshRouteData();
}

/* ==================== LOGIKA DAPUR & ADMIN ==================== */

async function changeOrderStatus(orderId, nextOrderStatus, nextPaymentStatus = null) {
  try {
    const body = {};
    if (nextOrderStatus) body.order_status = nextOrderStatus;
    if (nextPaymentStatus) body.payment_status = nextPaymentStatus;

    await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/status`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    showToast("Status pesanan diperbarui");
    await refreshRouteData();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleStoreUpdate(event) {
  event.preventDefault();
  const form = event.target;
  try {
    await apiFetch("/api/admin/store", {
      method: "PUT",
      body: JSON.stringify({
        is_open: form.is_open.checked,
        announcement: form.announcement.value,
      }),
    });
    showToast("Pengaturan toko disimpan!");
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleMenuSave(event) {
  event.preventDefault();
  const form = event.target;
  const payload = {
    name: form.name.value,
    category: form.category.value,
    description: form.description.value,
    price: Number(form.price.value),
    cost_price: Number(form.cost_price.value),
    image_url: form.image_url.value,
    daily_quota: Number(form.daily_quota.value),
    is_available: form.is_available.checked,
  };

  try {
    if (state.editingMenu && state.editingMenu.id) {
      await apiFetch(`/api/admin/menus/${state.editingMenu.id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      showToast("Menu berhasil diperbarui!");
    } else {
      await apiFetch("/api/admin/menus", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      showToast("Menu baru ditambahkan!");
    }
    state.editingMenu = null;
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleDeleteMenu(menuId) {
  if (!confirm("Hapus menu ini dari daftar?")) return;
  try {
    await apiFetch(`/api/admin/menus/${menuId}`, { method: "DELETE" });
    showToast("Menu dihapus");
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleCreateStaff(event) {
  event.preventDefault();
  const form = event.target;
  try {
    await apiFetch("/api/admin/staff", {
      method: "POST",
      body: JSON.stringify({
        name: form.name.value,
        phone: form.phone.value,
        pin: form.pin.value,
      }),
    });
    form.reset();
    showToast("Akun karyawan dapur berhasil dibuat!");
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleDeleteStaff(staffId) {
  if (!confirm("Hapus akses karyawan ini?")) return;
  try {
    await apiFetch(`/api/admin/staff/${encodeURIComponent(staffId)}`, { method: "DELETE" });
    showToast("Akun karyawan dihapus");
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

/* ==================== RENDERING KOMPONEN UI ==================== */

function getCategoryEmoji(category) {
  const cat = (category || "").toLowerCase();
  if (cat.includes("nasi")) return "🍛";
  if (cat.includes("minum")) return "🥤";
  return "🥟";
}

function renderCustomerHome() {
  const categories = ["Semua", ...new Set(state.menus.map((m) => m.category))];
  const filteredMenus = state.menus.filter((m) => {
    const matchCat = state.selectedCategory === "Semua" || m.category === state.selectedCategory;
    const q = state.searchQuery.toLowerCase();
    const matchSearch =
      !q ||
      m.name.toLowerCase().includes(q) ||
      (m.description || "").toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  return `
    <header class="store-header">
      <div class="header-top">
        <div class="brand-wrap">
          <div class="brand-logo">🌿</div>
          <div>
            <h1 class="brand-title">Hanin Cooking</h1>
            <p class="brand-subtitle">Nasi Daun Jeruk & Lauk Rumahan</p>
          </div>
        </div>
        <div class="status-pill ${state.store.is_open ? "open" : "closed"}">
          <span class="status-dot"></span>
          <span>${state.store.is_open ? "BUKA" : "TUTUP"}</span>
        </div>
      </div>

      ${
        state.store.announcement
          ? `<div class="announcement-bar"><span>📢</span><span>${escapeHtml(state.store.announcement)}</span></div>`
          : ""
      }

      <div class="mode-switch">
        <button type="button" class="mode-btn ${state.orderMode === "delivery" ? "active" : ""}" onclick="setOrderMode('delivery')">
          🛵 Antar ke Lokasi
        </button>
        <button type="button" class="mode-btn ${state.orderMode === "pickup" ? "active" : ""}" onclick="setOrderMode('pickup')">
          🛍️ Ambil Sendiri
        </button>
      </div>
    </header>

    <div class="category-sticky">
      <input
        type="search"
        class="search-box"
        placeholder="Cari nasi daun jeruk, ayam crispy, sambal..."
        value="${escapeHtml(state.searchQuery)}"
        oninput="setSearchQuery(this.value)"
      />
      <div class="category-tabs">
        ${categories
          .map(
            (cat) => `
          <button
            type="button"
            class="cat-chip ${state.selectedCategory === cat ? "active" : ""}"
            onclick="setSelectedCategory('${escapeHtml(cat)}')"
          >
            ${escapeHtml(cat)}
          </button>
        `
          )
          .join("")}
      </div>
    </div>

    <main class="section-wrap">
      <div class="section-heading">
        <span>${escapeHtml(state.selectedCategory === "Semua" ? "Daftar Menu Hari Ini" : state.selectedCategory)}</span>
        <span style="font-size: 12px; color: var(--text-muted); font-weight: 600;">${filteredMenus.length} menu</span>
      </div>

      <div class="menu-list">
        ${
          filteredMenus.length === 0
            ? `<div class="card-box" style="text-align:center; color: var(--text-muted);">Menu tidak ditemukan.</div>`
            : filteredMenus
                .map((m) => {
                  const inCart = state.cart[m.id];
                  const soldOut = !m.is_available || m.daily_quota <= 0 || !state.store.is_open;
                  return `
                    <article class="menu-card ${soldOut ? "sold-out" : ""}">
                      <div class="menu-main">
                        <div class="menu-thumb">
                          ${
                            m.image_url
                              ? `<img src="${escapeHtml(m.image_url)}" alt="${escapeHtml(m.name)}" loading="lazy" />`
                              : `<span class="menu-thumb-emoji">${getCategoryEmoji(m.category)}</span><span class="menu-thumb-tag">${escapeHtml(m.category)}</span>`
                          }
                        </div>
                        <div class="menu-info">
                          <h2 class="menu-title">${escapeHtml(m.name)}</h2>
                          <p class="menu-desc">${escapeHtml(m.description)}</p>
                          <div class="menu-bottom-row">
                            <div class="menu-price-wrap">
                              <span class="menu-price">${formatRupiah(m.price)}</span>
                              <span class="menu-quota ${m.daily_quota <= 5 ? "low" : ""}">
                                ${!m.is_available || m.daily_quota <= 0 ? "Habis" : `Sisa ${m.daily_quota} porsi`}
                              </span>
                            </div>

                            ${
                              inCart && inCart.quantity > 0
                                ? `
                                  <div class="stepper">
                                    <button type="button" class="stepper-btn" onclick="updateCartQty(${m.id}, -1)">−</button>
                                    <span class="stepper-qty">${inCart.quantity}</span>
                                    <button type="button" class="stepper-btn" onclick="updateCartQty(${m.id}, 1)">+</button>
                                  </div>
                                `
                                : `
                                  <button type="button" class="btn-add" ${soldOut ? "disabled" : ""} onclick="updateCartQty(${m.id}, 1)">
                                    ${!state.store.is_open ? "Tutup" : !m.is_available || m.daily_quota <= 0 ? "Habis" : "+ Tambah"}
                                  </button>
                                `
                            }
                          </div>
                        </div>
                      </div>

                      ${
                        inCart && inCart.quantity > 0
                          ? `
                            <input
                              type="text"
                              class="item-note-input"
                              placeholder="Catatan item (contoh: sambal pisah, ekstra pedas)..."
                              value="${escapeHtml(inCart.item_notes || "")}"
                              oninput="updateCartNote(${m.id}, this.value)"
                            />
                          `
                          : ""
                      }
                    </article>
                  `;
                })
                .join("")
        }
      </div>
    </main>
  `;
}

function renderStatusLabel(status) {
  const map = {
    queued: "Antre",
    cooking: "Dimasak",
    delivering: "Diantar / Siap",
    completed: "Selesai",
    cancelled: "Dibatalkan",
  };
  return map[status] || status;
}

function renderCustomerHistory() {
  const activeOrders = state.orders.filter((o) =>
    ["queued", "cooking", "delivering"].includes(o.order_status)
  );
  const pastOrders = state.orders.filter(
    (o) => !["queued", "cooking", "delivering"].includes(o.order_status)
  );

  return `
    <header class="store-header" style="padding-bottom: 16px;">
      <div class="header-top">
        <div>
          <h1 class="brand-title">History Pesanan</h1>
          <p class="brand-subtitle">
            ${state.user ? `Riwayat tersimpan untuk ${escapeHtml(state.user.name)}` : "Riwayat pesanan di perangkat ini"}
          </p>
        </div>
        <button type="button" class="btn-secondary" style="padding: 6px 12px;" onclick="refreshRouteData()">
          ↻ Refresh
        </button>
      </div>
    </header>

    <main class="section-wrap">
      ${activeOrders
        .map((ord) => {
          const steps = ["queued", "cooking", "delivering", "completed"];
          const currentIndex = steps.indexOf(ord.order_status);
          return `
            <section class="live-tracker-card">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <div>
                  <div style="font-size:11.5px; opacity:0.8;">NOMOR ANTREAN AKTIF</div>
                  <div style="font-size:13px; margin-top:2px;">${escapeHtml(ord.customer_name)} • ${escapeHtml(ord.delivery_location)}</div>
                </div>
                <span class="queue-badge">#${String(ord.queue_number).padStart(2, "0")}</span>
              </div>

              <div class="progress-steps">
                ${["Antre", "Dimasak", "Diantar", "Selesai"]
                  .map((label, idx) => {
                    let cls = "step-pill";
                    if (idx < currentIndex) cls += " done";
                    else if (idx === currentIndex) cls += " current";
                    return `<div class="${cls}">${label}</div>`;
                  })
                  .join("")}
              </div>

              <div style="border-top: 1px solid rgba(255,255,255,0.15); padding-top: 10px; font-size: 13px;">
                ${ord.items
                  .map(
                    (it) => `
                    <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                      <span>${it.quantity}x ${escapeHtml(it.menu_name)} ${it.item_notes ? `(${escapeHtml(it.item_notes)})` : ""}</span>
                      <span class="mono">${formatRupiah(it.unit_price * it.quantity)}</span>
                    </div>
                  `
                  )
                  .join("")}
                <div style="display:flex; justify-content:space-between; font-weight:800; margin-top:8px; padding-top:6px; border-top:1px dashed rgba(255,255,255,0.2);">
                  <span>Total (${ord.payment_method.toUpperCase()} • ${ord.payment_status === "paid" ? "Lunas" : "Bayar saat terima"})</span>
                  <span class="mono">${formatRupiah(ord.total_amount)}</span>
                </div>
              </div>
            </section>
          `;
        })
        .join("")}

      <div class="section-heading">
        <span>Riwayat Sebelumnya</span>
        <span style="font-size:12px; color:var(--text-muted);">${pastOrders.length} transaksi</span>
      </div>

      ${
        state.orders.length === 0
          ? `
            <div class="card-box" style="text-align:center; padding: 28px 16px;">
              <div style="font-size: 32px; margin-bottom: 8px;">🍱</div>
              <div style="font-weight: 700;">Belum ada pesanan</div>
              <p style="font-size: 13px; color: var(--text-muted); margin: 6px 0 14px;">
                Yuk pilih Nasi Daun Jeruk favoritmu di tab Beranda!
              </p>
              <button type="button" class="btn-add" onclick="setActiveTab('home')">Lihat Menu</button>
            </div>
          `
          : pastOrders.length === 0
          ? `<div class="card-box" style="text-align:center; color:var(--text-muted); font-size:13px;">Semua pesananmu saat ini sedang diproses di atas.</div>`
          : pastOrders
              .map(
                (ord) => `
                <article class="card-box">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <span class="mono" style="font-weight:700; font-size:13px;">Antrean #${String(ord.queue_number).padStart(2, "0")}</span>
                    <span class="badge badge-${ord.order_status}">${renderStatusLabel(ord.order_status)}</span>
                  </div>
                  <div style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">
                    ${new Date(ord.created_at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })} • ${escapeHtml(ord.delivery_location)}
                  </div>
                  <div style="font-size:13px; margin-bottom:10px;">
                    ${ord.items.map((it) => `${it.quantity}x ${escapeHtml(it.menu_name)}`).join(", ")}
                  </div>
                  <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid var(--border-subtle); padding-top:10px;">
                    <span class="mono" style="font-weight:700;">${formatRupiah(ord.total_amount)}</span>
                    <button type="button" class="btn-secondary" onclick="reorderFromHistory('${ord.id}')">
                      ↻ Pesan Lagi
                    </button>
                  </div>
                </article>
              `
              )
              .join("")
      }
    </main>
  `;
}

function renderCustomerProfile() {
  if (!state.user) {
    return `
      <header class="store-header" style="padding-bottom: 16px;">
        <h1 class="brand-title">Akun Hanin Cooking</h1>
        <p class="brand-subtitle">Simpan lokasi antar, riwayat permanen & kumpulkan stamp</p>
      </header>

      <main class="section-wrap">
        <div class="card-box" style="background: var(--emerald-soft); border-color: rgba(15,36,29,0.15);">
          <div style="font-weight: 800; color: var(--emerald-dark); margin-bottom: 4px;">🎁 Keuntungan Member Gratis</div>
          <div style="font-size: 12.5px; color: var(--text-main);">
            • Checkout 3 detik tanpa ketik ulang nama & ruangan<br/>
            • Riwayat pesanan aman tersimpan walau ganti HP<br/>
            • Kumpulkan <strong>10 Stamp</strong> untuk klaim bonus porsi!
          </div>
        </div>

        <div class="card-box">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:14px;">
            <button type="button" class="cat-chip ${state.authTab === "login" ? "active" : ""}" onclick="setAuthTab('login')">Masuk</button>
            <button type="button" class="cat-chip ${state.authTab === "register" ? "active" : ""}" onclick="setAuthTab('register')">Daftar Baru</button>
          </div>

          ${
            state.authTab === "login"
              ? `
                <form onsubmit="handleAuthSubmit(event, 'login')">
                  <div class="form-group">
                    <label class="form-label">Nomor WhatsApp / HP</label>
                    <input type="tel" name="phone" class="form-input" placeholder="08xxxxxxxxxx" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">PIN (4 - 6 digit)</label>
                    <input type="password" name="pin" inputmode="numeric" maxlength="6" class="form-input" placeholder="••••••" required />
                  </div>
                  <button type="submit" class="btn-primary">Masuk ke Akun</button>
                </form>
              `
              : `
                <form onsubmit="handleAuthSubmit(event, 'register')">
                  <div class="form-group">
                    <label class="form-label">Nama Panggilan</label>
                    <input type="text" name="name" class="form-input" placeholder="Contoh: Roppan / Budi" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Nomor WhatsApp / HP</label>
                    <input type="tel" name="phone" class="form-input" placeholder="08xxxxxxxxxx" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Buat PIN (4 - 6 digit angka)</label>
                    <input type="password" name="pin" inputmode="numeric" maxlength="6" class="form-input" placeholder="Contoh: 123456" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Titik Antar Langganan (Opsional)</label>
                    <input type="text" name="default_address" class="form-input" placeholder="Contoh: Bengkel Body / Ruang SA / Blok B2" />
                  </div>
                  <button type="submit" class="btn-primary">Daftar Sekarang</button>
                </form>
              `
          }
        </div>
      </main>
    `;
  }

  const stampProgress = state.user.stamps % 10;
  const completedCycles = Math.floor(state.user.stamps / 10);

  return `
    <header class="store-header" style="padding-bottom: 16px;">
      <div class="header-top">
        <div>
          <h1 class="brand-title">Profil Member</h1>
          <p class="brand-subtitle">${escapeHtml(state.user.phone)}</p>
        </div>
        <button type="button" class="btn-secondary" style="padding: 6px 12px;" onclick="handleLogout()">
          Keluar
        </button>
      </div>
    </header>

    <main class="section-wrap">
      <section class="member-card">
        <div style="display:flex; justify-content:space-between; align-items:flex-start;">
          <div>
            <div style="font-size:11px; letter-spacing:0.08em; opacity:0.75;">HANIN LOYALTY CARD</div>
            <div style="font-size:19px; font-weight:800; margin-top:2px;">${escapeHtml(state.user.name)}</div>
          </div>
          <div style="text-align:right;">
            <div class="mono" style="font-size:18px; font-weight:700; color:#FFD77A;">${state.user.stamps} Stamp</div>
            ${completedCycles > 0 ? `<div style="font-size:11px; color:#8CF0C3;">${completedCycles}x Reward Tercapai</div>` : ""}
          </div>
        </div>

        <div class="stamp-grid">
          ${Array.from({ length: 10 })
            .map((_, idx) => {
              const filled = idx < stampProgress || (state.user.stamps > 0 && stampProgress === 0);
              return `<div class="stamp-slot ${filled ? "filled" : ""}">${filled ? "🌿" : idx + 1}</div>`;
            })
            .join("")}
        </div>
        <div style="font-size:11.5px; opacity:0.8; margin-top:10px;">
          Setiap 1 pesanan selesai otomatis menambah +1 Stamp loyalitas.
        </div>
      </section>

      ${
        state.user.role === "admin" || state.user.role === "staff"
          ? `
            <div class="card-box" style="display:flex; gap:8px; justify-content:space-between; align-items:center;">
              <div style="font-size:13px; font-weight:700;">Akses Internal (${state.user.role.toUpperCase()})</div>
              <div style="display:flex; gap:8px;">
                <button type="button" class="btn-secondary" onclick="navigateTo('dapur')">Layar Dapur</button>
                ${state.user.role === "admin" ? `<button type="button" class="btn-add" onclick="navigateTo('admin')">Panel Admin</button>` : ""}
              </div>
            </div>
          `
          : ""
      }

      <div class="card-box">
        <div class="section-heading">Pengaturan Akun & Titik Antar</div>
        <form onsubmit="handleProfileUpdate(event)">
          <div class="form-group">
            <label class="form-label">Nama Lengkap / Panggilan</label>
            <input type="text" name="name" class="form-input" value="${escapeHtml(state.user.name)}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Titik Antar Default (Otomatis terisi saat checkout)</label>
            <input type="text" name="default_address" class="form-input" value="${escapeHtml(state.user.default_address || "")}" placeholder="Contoh: Ruang Istirahat / Pos Depan" />
          </div>
          <div class="form-group">
            <label class="form-label">Ganti PIN Baru (Kosongkan jika tidak ingin mengubah)</label>
            <input type="password" name="new_pin" inputmode="numeric" maxlength="6" class="form-input" placeholder="PIN baru 4-6 digit" />
          </div>
          <button type="submit" class="btn-primary">Simpan Perubahan</button>
        </form>
      </div>
    </main>
  `;
}

function renderCheckoutModal() {
  if (!state.checkoutOpen) return "";
  const entries = getCartEntries();
  const { count, total } = getCartTotals();

  return `
    <div class="modal-backdrop" onclick="if(event.target === this) closeCheckout()">
      <div class="bottom-sheet">
        <div class="sheet-header">
          <h2 class="sheet-title">Konfirmasi Pesanan (${count} Item)</h2>
          <button type="button" class="close-btn" onclick="closeCheckout()">✕</button>
        </div>

        <div class="card-box" style="background:#FAF7F0; margin-bottom:14px;">
          ${entries
            .map(
              (e) => `
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; font-size:13.5px;">
                <div>
                  <strong>${e.quantity}x</strong> ${escapeHtml(e.menu.name)}
                  ${e.item_notes ? `<div style="font-size:11.5px; color:var(--sambal-orange);">Catatan: ${escapeHtml(e.item_notes)}</div>` : ""}
                </div>
                <span class="mono" style="font-weight:700;">${formatRupiah(e.menu.price * e.quantity)}</span>
              </div>
            `
            )
            .join("")}
          <div style="display:flex; justify-content:space-between; border-top:1px solid var(--border-subtle); padding-top:8px; margin-top:8px; font-weight:800; font-size:15px;">
            <span>Total Bayar</span>
            <span class="mono" style="color:var(--emerald-dark);">${formatRupiah(total)}</span>
          </div>
        </div>

        <form onsubmit="handleCheckoutSubmit(event)">
          <div class="form-group">
            <label class="form-label">Nama Pemesan *</label>
            <input
              type="text"
              name="customer_name"
              class="form-input"
              value="${escapeHtml(state.user ? state.user.name : "")}"
              placeholder="Masukkan nama kamu"
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label">${state.orderMode === "delivery" ? "Titik Antar / Ruangan / Alamat *" : "Keterangan Jam Ambil *"}</label>
            <input
              type="text"
              name="delivery_location"
              class="form-input"
              value="${escapeHtml(state.user ? state.user.default_address : state.orderMode === "pickup" ? "Ambil di Tempat" : "")}"
              placeholder="${state.orderMode === "delivery" ? "Contoh: Ruang SA / Area Salon / Blok C No. 4" : "Contoh: Ambil jam 12.00 siang"}"
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label">Nomor WhatsApp (Opsional untuk info pengantaran)</label>
            <input
              type="tel"
              name="customer_phone"
              class="form-input"
              value="${escapeHtml(state.user ? state.user.phone : "")}"
              placeholder="08xxxxxxxxxx"
            />
          </div>

          <div class="form-group">
            <label class="form-label">Metode Pembayaran</label>
            <select name="payment_method" class="form-select">
              <option value="cash">Tunai / Cash (Bayar saat pesanan sampai)</option>
              <option value="qris">QRIS / Transfer</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">Catatan Tambahan (Opsional)</label>
            <input type="text" name="notes" class="form-input" placeholder="Contoh: Sendok plastik 2, titip di meja depan" />
          </div>

          <button type="submit" class="btn-primary">Kirim Pesanan Sekarang</button>
        </form>
      </div>
    </div>
  `;
}

/* ==================== RENDERING DAPUR & ADMIN ==================== */

function renderStaffLoginGate(targetTitle) {
  return `
    <div class="staff-topbar">
      <strong>Hanin Cooking • ${targetTitle}</strong>
      <button type="button" class="btn-secondary" style="padding:5px 10px;" onclick="navigateTo('customer')">← Ke Menu</button>
    </div>
    <main class="section-wrap">
      <div class="card-box" style="margin-top: 20px;">
        <h2 style="margin:0 0 6px; font-size:18px;">Login ${targetTitle}</h2>
        <p style="margin:0 0 14px; font-size:13px; color:var(--text-muted);">
          Masukkan nomor HP dan PIN akun staf atau owner yang terdaftar.
        </p>
        <form onsubmit="handleAuthSubmit(event, 'login')">
          <div class="form-group">
            <label class="form-label">Nomor HP</label>
            <input type="tel" name="phone" class="form-input" placeholder="08xxxxxxxxxx" required />
          </div>
          <div class="form-group">
            <label class="form-label">PIN</label>
            <input type="password" name="pin" inputmode="numeric" maxlength="6" class="form-input" placeholder="••••••" required />
          </div>
          <button type="submit" class="btn-primary">Masuk</button>
        </form>
      </div>
    </main>
  `;
}

function renderKitchenView() {
  if (!state.user || (state.user.role !== "staff" && state.user.role !== "admin")) {
    return renderStaffLoginGate("Layar Dapur");
  }

  return `
    <div class="staff-topbar">
      <div>
        <strong>👨‍🍳 Layar Dapur Hanin Cooking</strong>
        <div style="font-size:11.5px; opacity:0.8;">Auto-refresh tiap 5 detik • Halo, ${escapeHtml(state.user.name)}</div>
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-secondary" style="padding:6px 10px;" onclick="playOrderChime()">🔔 Tes Suara</button>
        <button type="button" class="btn-secondary" style="padding:6px 10px;" onclick="navigateTo('customer')">Menu</button>
      </div>
    </div>

    <main class="section-wrap">
      <div class="section-heading">
        <span>Antrean Pesanan Aktif</span>
        <span class="mono">${state.kitchenOrders.length} pesanan</span>
      </div>

      ${
        state.kitchenOrders.length === 0
          ? `<div class="card-box" style="text-align:center; padding:32px; color:var(--text-muted);">Belum ada pesanan aktif yang perlu dimasak.</div>`
          : state.kitchenOrders
              .map(
                (ord) => `
                <article class="card-box" style="border-left: 5px solid var(--sambal-orange);">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                      <span class="queue-badge" style="font-size:16px;">#${String(ord.queue_number).padStart(2, "0")}</span>
                      <div>
                        <div style="font-weight:800;">${escapeHtml(ord.customer_name)}</div>
                        <div style="font-size:12px; color:var(--text-muted);">
                          ${ord.order_mode === "delivery" ? "🛵 Antar:" : "🛍️ Ambil:"} <strong>${escapeHtml(ord.delivery_location)}</strong>
                        </div>
                      </div>
                    </div>
                    <span class="badge badge-${ord.order_status}">${renderStatusLabel(ord.order_status)}</span>
                  </div>

                  <div style="background:#FAF7F0; padding:10px; border-radius:10px; margin-bottom:10px;">
                    ${ord.items
                      .map(
                        (it) => `
                        <div style="font-size:14px; margin-bottom:4px;">
                          <strong>${it.quantity}x ${escapeHtml(it.menu_name)}</strong>
                          ${it.item_notes ? `<span style="color:var(--sambal-orange); font-size:12.5px;"> — [${escapeHtml(it.item_notes)}]</span>` : ""}
                        </div>
                      `
                      )
                      .join("")}
                    ${ord.notes ? `<div style="font-size:12px; color:var(--emerald-dark); margin-top:6px;">📝 Catatan order: ${escapeHtml(ord.notes)}</div>` : ""}
                  </div>

                  <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div>
                      <span class="mono" style="font-weight:700;">${formatRupiah(ord.total_amount)}</span>
                      <button
                        type="button"
                        class="badge"
                        style="border:none; cursor:pointer; margin-left:6px; background:${ord.payment_status === "paid" ? "#DCFCE7" : "#FEE2E2"}; color:${ord.payment_status === "paid" ? "#166534" : "#991B1B"};"
                        onclick="changeOrderStatus('${ord.id}', null, '${ord.payment_status === "paid" ? "unpaid" : "paid"}')"
                      >
                        ${ord.payment_method.toUpperCase()}: ${ord.payment_status === "paid" ? "LUNAS ✓" : "BELUM BAYAR"}
                      </button>
                    </div>

                    <div style="display:flex; gap:6px;">
                      ${
                        ord.order_status === "queued"
                          ? `<button type="button" class="btn-add" onclick="changeOrderStatus('${ord.id}', 'cooking')">🔥 Mulai Masak</button>`
                          : ""
                      }
                      ${
                        ord.order_status === "cooking"
                          ? `<button type="button" class="btn-add" style="background:#1E40AF;" onclick="changeOrderStatus('${ord.id}', 'delivering')">🛵 Antar / Siap</button>`
                          : ""
                      }
                      ${
                        ["queued", "cooking", "delivering"].includes(ord.order_status)
                          ? `<button type="button" class="btn-add" style="background:var(--success);" onclick="changeOrderStatus('${ord.id}', 'completed', 'paid')">✅ Selesai</button>`
                          : ""
                      }
                    </div>
                  </div>
                </article>
              `
              )
              .join("")
      }
    </main>
  `;
}

function renderAdminView() {
  if (!state.user || state.user.role !== "admin") {
    return renderStaffLoginGate("Admin Owner");
  }

  return `
    <div class="staff-topbar">
      <div>
        <strong>👑 Admin Hanin Cooking</strong>
        <div style="font-size:11.5px; opacity:0.8;">Kontrol Penuh Operasional & Keuangan</div>
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-secondary" style="padding:6px 10px;" onclick="navigateTo('dapur')">Dapur</button>
        <button type="button" class="btn-secondary" style="padding:6px 10px;" onclick="navigateTo('customer')">Menu</button>
      </div>
    </div>

    <main class="section-wrap">
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">Omzet Selesai</div>
          <div class="stat-val">${formatRupiah(state.finance.gross_revenue)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Modal (HPP)</div>
          <div class="stat-val">${formatRupiah(state.finance.total_cost)}</div>
        </div>
        <div class="stat-card" style="background:var(--emerald-soft);">
          <div class="stat-label">Profit Bersih</div>
          <div class="stat-val" style="color:var(--success);">${formatRupiah(state.finance.net_profit)}</div>
        </div>
      </div>

      <div class="category-tabs" style="margin-bottom:14px;">
        <button type="button" class="cat-chip ${state.adminTab === "orders" ? "active" : ""}" onclick="setAdminTab('orders')">Semua Order (${state.orders.length})</button>
        <button type="button" class="cat-chip ${state.adminTab === "menus" ? "active" : ""}" onclick="setAdminTab('menus')">Kelola Menu (${state.menus.length})</button>
        <button type="button" class="cat-chip ${state.adminTab === "store" ? "active" : ""}" onclick="setAdminTab('store')">Buka/Tutup Toko</button>
        <button type="button" class="cat-chip ${state.adminTab === "staff" ? "active" : ""}" onclick="setAdminTab('staff')">Karyawan (${state.staffList.length})</button>
      </div>

      ${
        state.adminTab === "store"
          ? `
            <div class="card-box">
              <div class="section-heading">Status Operasional Toko</div>
              <form onsubmit="handleStoreUpdate(event)">
                <div class="form-group" style="display:flex; align-items:center; gap:10px;">
                  <input type="checkbox" id="storeOpenCheck" name="is_open" ${state.store.is_open ? "checked" : ""} style="width:20px; height:20px;" />
                  <label for="storeOpenCheck" style="font-weight:700;">Toko Sedang BUKA (Terima Pesanan)</label>
                </div>
                <div class="form-group">
                  <label class="form-label">Pengumuman Banner Pelanggan</label>
                  <textarea name="announcement" rows="3" class="form-textarea">${escapeHtml(state.store.announcement)}</textarea>
                </div>
                <button type="submit" class="btn-primary">Simpan Status Toko</button>
              </form>
            </div>
          `
          : state.adminTab === "menus"
          ? `
            <div class="card-box">
              <div class="section-heading">
                <span>${state.editingMenu ? `Edit Menu: ${escapeHtml(state.editingMenu.name)}` : "Tambah Menu Baru"}</span>
                ${state.editingMenu ? `<button type="button" class="btn-secondary" onclick="cancelEditMenu()">Batal Edit</button>` : ""}
              </div>
              <form onsubmit="handleMenuSave(event)">
                <div class="form-group">
                  <label class="form-label">Nama Menu</label>
                  <input type="text" name="name" class="form-input" value="${escapeHtml(state.editingMenu?.name || "")}" required />
                </div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                  <div class="form-group">
                    <label class="form-label">Kategori</label>
                    <input type="text" name="category" class="form-input" value="${escapeHtml(state.editingMenu?.category || "Paket Nasi")}" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Kuota Porsi Harian</label>
                    <input type="number" name="daily_quota" class="form-input" value="${state.editingMenu?.daily_quota ?? 30}" required />
                  </div>
                </div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                  <div class="form-group">
                    <label class="form-label">Harga Jual (Rp)</label>
                    <input type="number" name="price" class="form-input" value="${state.editingMenu?.price ?? 15000}" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Modal / HPP (Rp)</label>
                    <input type="number" name="cost_price" class="form-input" value="${state.editingMenu?.cost_price ?? 8500}" required />
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-label">Deskripsi Singkat</label>
                  <input type="text" name="description" class="form-input" value="${escapeHtml(state.editingMenu?.description || "")}" />
                </div>
                <div class="form-group">
                  <label class="form-label">URL Foto Makanan (Opsional)</label>
                  <input type="text" name="image_url" class="form-input" value="${escapeHtml(state.editingMenu?.image_url || "")}" placeholder="https://..." />
                </div>
                <div class="form-group" style="display:flex; align-items:center; gap:8px;">
                  <input type="checkbox" id="menuAvailCheck" name="is_available" ${state.editingMenu ? (state.editingMenu.is_available ? "checked" : "") : "checked"} />
                  <label for="menuAvailCheck" style="font-size:13px; font-weight:700;">Menu Tersedia (Aktif)</label>
                </div>
                <button type="submit" class="btn-primary">${state.editingMenu ? "Update Menu" : "Simpan Menu Baru"}</button>
              </form>
            </div>

            ${state.menus
              .map(
                (m) => `
                <div class="card-box" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                  <div>
                    <div style="font-weight:700;">${escapeHtml(m.name)}</div>
                    <div class="mono" style="font-size:12px; color:var(--text-muted);">
                      Jual ${formatRupiah(m.price)} • Modal ${formatRupiah(m.cost_price)} • Kuota ${m.daily_quota}
                    </div>
                  </div>
                  <div style="display:flex; gap:6px;">
                    <button type="button" class="btn-secondary" onclick="startEditMenu(${m.id})">Edit</button>
                    <button type="button" class="btn-secondary" style="color:var(--danger);" onclick="handleDeleteMenu(${m.id})">Hapus</button>
                  </div>
                </div>
              `
              )
              .join("")}
          `
          : state.adminTab === "staff"
          ? `
            <div class="card-box">
              <div class="section-heading">Tambah Akun Karyawan Dapur</div>
              <form onsubmit="handleCreateStaff(event)">
                <div class="form-group">
                  <label class="form-label">Nama Karyawan</label>
                  <input type="text" name="name" class="form-input" required />
                </div>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                  <div class="form-group">
                    <label class="form-label">Nomor HP</label>
                    <input type="tel" name="phone" class="form-input" required />
                  </div>
                  <div class="form-group">
                    <label class="form-label">PIN Login</label>
                    <input type="text" name="pin" maxlength="6" class="form-input" required />
                  </div>
                </div>
                <button type="submit" class="btn-primary">Buat Akun Karyawan</button>
              </form>
            </div>

            ${state.staffList
              .map(
                (st) => `
                <div class="card-box" style="display:flex; justify-content:space-between; align-items:center;">
                  <div>
                    <div style="font-weight:700;">${escapeHtml(st.name)} <span class="badge badge-cooking">${st.role}</span></div>
                    <div class="mono" style="font-size:12px; color:var(--text-muted);">${escapeHtml(st.phone)}</div>
                  </div>
                  ${
                    st.role === "staff"
                      ? `<button type="button" class="btn-secondary" style="color:var(--danger);" onclick="handleDeleteStaff('${st.id}')">Hapus</button>`
                      : ""
                  }
                </div>
              `
              )
              .join("")}
          `
          : `
            ${state.orders
              .map(
                (ord) => `
                <div class="card-box">
                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <strong>#${String(ord.queue_number).padStart(2, "0")} • ${escapeHtml(ord.customer_name)}</strong>
                    <span class="badge badge-${ord.order_status}">${renderStatusLabel(ord.order_status)}</span>
                  </div>
                  <div style="font-size:12px; color:var(--text-muted); margin:4px 0;">
                    ${escapeHtml(ord.delivery_location)} • ${ord.items.map((i) => `${i.quantity}x ${escapeHtml(i.menu_name)}`).join(", ")}
                  </div>
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
                    <span class="mono" style="font-weight:700;">${formatRupiah(ord.total_amount)}</span>
                    ${
                      ord.order_status !== "cancelled" && ord.order_status !== "completed"
                        ? `<button type="button" class="btn-secondary" style="color:var(--danger); padding:4px 10px;" onclick="changeOrderStatus('${ord.id}', 'cancelled')">Batalkan</button>`
                        : ""
                    }
                  </div>
                </div>
              `
              )
              .join("")}
          `
      }
    </main>
  `;
}

/* ==================== HELPER STATE & RENDER UTAMA ==================== */

window.setActiveTab = (tab) => {
  state.activeTab = tab;
  if (tab === "history") fetchCustomerOrders().then(render);
  else render();
};

window.setAuthTab = (tab) => {
  state.authTab = tab;
  render();
};

window.setAdminTab = (tab) => {
  state.adminTab = tab;
  render();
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

window.openCheckout = () => {
  state.checkoutOpen = true;
  render();
};

window.closeCheckout = () => {
  state.checkoutOpen = false;
  render();
};

window.startEditMenu = (menuId) => {
  state.editingMenu = state.menus.find((m) => m.id === menuId) || null;
  render();
};

window.cancelEditMenu = () => {
  state.editingMenu = null;
  render();
};

window.updateCartQty = updateCartQty;
window.updateCartNote = updateCartNote;
window.reorderFromHistory = reorderFromHistory;
window.handleCheckoutSubmit = handleCheckoutSubmit;
window.handleAuthSubmit = handleAuthSubmit;
window.handleProfileUpdate = handleProfileUpdate;
window.handleLogout = handleLogout;
window.changeOrderStatus = changeOrderStatus;
window.handleStoreUpdate = handleStoreUpdate;
window.handleMenuSave = handleMenuSave;
window.handleDeleteMenu = handleDeleteMenu;
window.handleCreateStaff = handleCreateStaff;
window.handleDeleteStaff = handleDeleteStaff;
window.navigateTo = navigateTo;
window.refreshRouteData = refreshRouteData;
window.playOrderChime = playOrderChime;

function render() {
  const root = document.getElementById("app");
  if (!root) return;

  if (state.route === "dapur") {
    root.className = "app-shell staff-mode";
    root.innerHTML = renderKitchenView();
    return;
  }

  if (state.route === "admin") {
    root.className = "app-shell staff-mode";
    root.innerHTML = renderAdminView();
    return;
  }

  root.className = "app-shell";
  const { count, total } = getCartTotals();

  let tabContent = "";
  if (state.activeTab === "home") tabContent = renderCustomerHome();
  else if (state.activeTab === "history") tabContent = renderCustomerHistory();
  else tabContent = renderCustomerProfile();

  root.innerHTML = `
    ${tabContent}

    ${
      state.activeTab === "home" && count > 0
        ? `
          <div class="floating-cart" onclick="openCheckout()">
            <div class="cart-summary-left">
              <span class="cart-count-label">${count} Item di Keranjang</span>
              <span class="cart-total-label">${formatRupiah(total)}</span>
            </div>
            <div class="cart-cta">Checkout →</div>
          </div>
        `
        : ""
    }

    <nav class="bottom-nav" aria-label="Navigasi Utama">
      <button type="button" class="nav-item ${state.activeTab === "home" ? "active" : ""}" onclick="setActiveTab('home')">
        <span class="nav-icon">🍱</span>
        <span>Beranda</span>
      </button>
      <button type="button" class="nav-item ${state.activeTab === "history" ? "active" : ""}" onclick="setActiveTab('history')">
        <span class="nav-icon">🧾</span>
        <span>History</span>
      </button>
      <button type="button" class="nav-item ${state.activeTab === "profile" ? "active" : ""}" onclick="setActiveTab('profile')">
        <span class="nav-icon">👤</span>
        <span>Profile</span>
      </button>
    </nav>

    ${renderCheckoutModal()}
  `;
}

// Daftarkan Service Worker PWA
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

// Inisialisasi awal dan polling status pesanan setiap 5 detik
refreshRouteData();
setInterval(() => {
  if (state.route === "dapur") {
    fetchKitchenData().then(render);
  } else if (state.route === "customer" && state.activeTab === "history") {
    fetchCustomerOrders().then(render);
  }
}, 5000);