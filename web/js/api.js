/* Modul ini menangani komunikasi API, unggahan, pembersihan aset, dan sinkronisasi data. */

/* ==================== KOMUNIKASI API & UPLOAD ==================== */

async function apiFetch(endpoint, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (state.user && state.user.session_token && !headers.Authorization) {
    headers.Authorization = `Bearer ${state.user.session_token}`;
  }

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (
      res.status === 401 &&
      state.user &&
      !endpoint.startsWith("/api/auth/")
    ) {
      state.user = null;
      state.orders = [];
      state.kitchenOrders = [];
      localStorage.removeItem(STORAGE_KEYS.USER);
      if (typeof render === "function") render();
    }
    const err = new Error(data.error || "Terjadi kesalahan pada server");
    err.code = data.code || "";
    throw err;
  }
  return data;
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Gagal membaca file"));
    reader.readAsDataURL(file);
  });
}

function compressImageIfNeeded(dataUrl, maxDim = 900, mimeType = "image/jpeg") {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width <= maxDim && height <= maxDim && mimeType === "image/png") {
        resolve(dataUrl);
        return;
      }
      if (width > height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (mimeType === "image/png") {
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/png"));
      } else {
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function trackPendingUploadedAsset(url) {
  if (typeof url !== "string") return;
  const trimmed = url.trim();
  if (!trimmed.startsWith("/uploads/")) return;
  if (!Array.isArray(state.pendingUploadedAssets)) {
    state.pendingUploadedAssets = [];
  }
  if (!state.pendingUploadedAssets.includes(trimmed)) {
    state.pendingUploadedAssets.push(trimmed);
  }
}

async function deleteUploadedAssetOnServer(assetUrl) {
  if (typeof assetUrl !== "string") return false;
  const trimmed = assetUrl.trim();
  if (!trimmed.startsWith("/uploads/")) return false;

  if (Array.isArray(state.pendingUploadedAssets)) {
    state.pendingUploadedAssets = state.pendingUploadedAssets.filter((u) => u !== trimmed);
  }

  try {
    const res = await apiFetch("/api/admin/upload/delete", {
      method: "POST",
      body: JSON.stringify({ url: trimmed }),
    });
    return Boolean(res && res.deleted);
  } catch {
    return false;
  }
}

async function cleanupPendingUploadedAssets(keepUrls = []) {
  if (!Array.isArray(state.pendingUploadedAssets) || state.pendingUploadedAssets.length === 0) {
    return;
  }
  const keepSet = new Set(
    (Array.isArray(keepUrls) ? keepUrls : [])
      .filter((u) => typeof u === "string")
      .map((u) => u.trim())
  );

  const toDelete = state.pendingUploadedAssets.filter((u) => !keepSet.has(u));
  state.pendingUploadedAssets = state.pendingUploadedAssets.filter((u) => keepSet.has(u));

  for (const orphanUrl of toDelete) {
    await deleteUploadedAssetOnServer(orphanUrl);
  }
}

async function uploadFileToServer(file, isImage = true, preserveAlpha = false, maxDim = 900) {
  state.isUploadingAsset = true;
  render();
  try {
    let dataUrl = await readFileAsDataURL(file);
    let outName = file.name || (isImage ? "photo.jpg" : "sound.mp3");
    if (isImage && file.type.startsWith("image/")) {
      const keepPng = preserveAlpha || file.type === "image/png";
      dataUrl = await compressImageIfNeeded(dataUrl, maxDim, keepPng ? "image/png" : "image/jpeg");
      if (keepPng && !outName.toLowerCase().endsWith(".png")) {
        outName = outName.replace(/\.[^/.]+$/, "") + ".png";
      }
    }
    const res = await apiFetch("/api/admin/upload", {
      method: "POST",
      body: JSON.stringify({
        filename: outName,
        data_base64: dataUrl,
      }),
    });
    if (res && res.url) {
      trackPendingUploadedAsset(res.url);
    }
    return res.url;
  } finally {
    state.isUploadingAsset = false;
    render();
  }
}

/* ==================== BUKTI PEMBAYARAN QRIS (BLOB URL TERAUTENTIKASI) ==================== */

window.__paymentProofBlobCache = window.__paymentProofBlobCache || new Map();
window.__paymentProofInflight = window.__paymentProofInflight || new Map();

function getOrderPaymentProofCacheKey(orderId, proofFile = "") {
  return `${String(orderId || "").trim()}::${String(proofFile || "").trim()}`;
}

function getCachedPaymentProofUrl(orderId, proofFile = "") {
  const oid = String(orderId || "").trim();
  const pf = String(proofFile || "").trim();
  if (!oid || !pf) return "";
  const key = getOrderPaymentProofCacheKey(oid, pf);
  return window.__paymentProofBlobCache.get(key) || "";
}

function revokeStalePaymentProofCache(orderId, activeProofFile = "") {
  const prefix = `${String(orderId || "").trim()}::`;
  const keepKey = getOrderPaymentProofCacheKey(orderId, activeProofFile);
  for (const [key, blobUrl] of window.__paymentProofBlobCache.entries()) {
    if (key.startsWith(prefix) && key !== keepKey) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // Abaikan jika URL sudah dilepas
      }
      window.__paymentProofBlobCache.delete(key);
    }
  }
}

async function ensureOrderPaymentProofUrl(orderId, proofFile = "") {
  const oid = String(orderId || "").trim();
  const pf = String(proofFile || "").trim();
  if (!oid || !pf) return "";

  const cacheKey = getOrderPaymentProofCacheKey(oid, pf);
  const existing = window.__paymentProofBlobCache.get(cacheKey);
  if (existing) return existing;

  if (window.__paymentProofInflight.has(cacheKey)) {
    return window.__paymentProofInflight.get(cacheKey);
  }

  const task = (async () => {
    try {
      const headers = {};
      if (state.user && state.user.session_token) {
        headers.Authorization = `Bearer ${state.user.session_token}`;
      }
      const res = await fetch(
        `${API_BASE}/api/orders/${encodeURIComponent(oid)}/payment-proof?v=${encodeURIComponent(pf)}`,
        { headers }
      );
      if (!res.ok) return "";
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      revokeStalePaymentProofCache(oid, pf);
      window.__paymentProofBlobCache.set(cacheKey, blobUrl);

      if (
        typeof render === "function" &&
        !(typeof isUserActivelyTypingInForm === "function" && isUserActivelyTypingInForm())
      ) {
        render();
      }
      return blobUrl;
    } catch {
      return "";
    } finally {
      window.__paymentProofInflight.delete(cacheKey);
    }
  })();

  window.__paymentProofInflight.set(cacheKey, task);
  return task;
}

function syncUpdatedOrderInState(updatedOrder) {
  if (!updatedOrder || !updatedOrder.id) return;
  if (Array.isArray(state.orders)) {
    state.orders = state.orders.map((o) => (o.id === updatedOrder.id ? updatedOrder : o));
  }
  if (Array.isArray(state.kitchenOrders)) {
    state.kitchenOrders = state.kitchenOrders.map((o) =>
      o.id === updatedOrder.id ? updatedOrder : o
    );
  }
  if (state.qrisModalOrder && state.qrisModalOrder.id === updatedOrder.id) {
    state.qrisModalOrder = updatedOrder;
  }
  if (state.paymentProofPreviewOrder && state.paymentProofPreviewOrder.id === updatedOrder.id) {
    state.paymentProofPreviewOrder = updatedOrder;
  }
}

async function uploadOrderPaymentProof(orderId, file) {
  const oid = String(orderId || "").trim();
  if (!oid || !file) {
    throw new Error("Pilih file gambar bukti pembayaran terlebih dahulu");
  }
  if (!file.type || !file.type.startsWith("image/")) {
    throw new Error("Bukti pembayaran harus berupa file gambar (JPG, PNG, atau WebP)");
  }

  state.isUploadingPaymentProof = true;
  if (typeof render === "function") render();

  try {
    let dataUrl = await readFileAsDataURL(file);
    dataUrl = await compressImageIfNeeded(dataUrl, 1280, "image/jpeg");
    const baseName = (file.name || "bukti-qris.jpg").replace(/\.[^/.]+$/, "");
    const outName = `${baseName || "bukti-qris"}.jpg`;

    const updatedOrder = await apiFetch(
      `/api/orders/${encodeURIComponent(oid)}/payment-proof`,
      {
        method: "POST",
        body: JSON.stringify({
          filename: outName,
          data_base64: dataUrl,
        }),
      }
    );

    syncUpdatedOrderInState(updatedOrder);
    if (updatedOrder && updatedOrder.payment_proof_file) {
      await ensureOrderPaymentProofUrl(updatedOrder.id, updatedOrder.payment_proof_file);
    }
    return updatedOrder;
  } finally {
    state.isUploadingPaymentProof = false;
    if (typeof render === "function") render();
  }
}

/* ==================== SINKRONISASI DATA ==================== */

function normalizeAutoVouchers(response) {
  if (Array.isArray(response)) return response;
  if (response && Array.isArray(response.vouchers)) return response.vouchers;
  return [];
}

async function fetchAvailableVouchersForCurrentUser() {
  const uid = state.user && state.user.id ? `?user_id=${encodeURIComponent(state.user.id)}` : "";
  const raw = await apiFetch(`/api/vouchers/auto${uid}`);
  return normalizeAutoVouchers(raw);
}

async function fetchStoreAndMenus() {
  let storeData;
  let menusData;
  try {
    [storeData, menusData] = await Promise.all([
      apiFetch("/api/store"),
      apiFetch("/api/menus"),
    ]);
  } catch (err) {
    console.error("Gagal memuat menu:", err);
    return;
  }

  state.store = { ...state.store, ...storeData };
  state.menus = menusData;

  if (typeof syncBrandMetadataToDocument === "function") {
    syncBrandMetadataToDocument();
  }

  try {
    state.autoVouchers = await fetchAvailableVouchersForCurrentUser();
  } catch {
    state.autoVouchers = [];
  }
  syncAutoAndSelectedVouchers();
}

function buildStaffHistoryOrdersEndpoint() {
  const preset = state.staffHistoryRangePreset || "today";
  if (preset === "today") {
    return "/api/orders?days=1";
  }
  if (preset === "week") {
    return "/api/orders?days=7";
  }
  if (preset === "month") {
    return "/api/orders?days=30";
  }
  if (preset === "custom") {
    const days = Math.max(1, Math.min(3650, Math.floor(Number(state.staffHistoryCustomDays) || 1)));
    return `/api/orders?days=${encodeURIComponent(days)}`;
  }
  if (preset === "all") {
    return "/api/orders?all=true";
  }
  return "/api/orders?days=1";
}

async function fetchCustomerOrders() {
  try {
    if (state.user && state.user.id) {
      const isInternalStaff =
        typeof isStaffOrAdminAccount === "function"
          ? isStaffOrAdminAccount()
          : ["staff", "admin"].includes(state.user.role);
      const ordersEndpoint = isInternalStaff
        ? buildStaffHistoryOrdersEndpoint()
        : `/api/orders?user_id=${encodeURIComponent(state.user.id)}`;

      const [ordersData, profileData, vouchersData] = await Promise.all([
        apiFetch(ordersEndpoint),
        apiFetch(`/api/users/${encodeURIComponent(state.user.id)}`),
        fetchAvailableVouchersForCurrentUser().catch(() => state.autoVouchers),
      ]);
      state.orders = ordersData;
      const sessionToken = state.user.session_token;
      state.user = { ...profileData, session_token: sessionToken };
      state.autoVouchers = vouchersData;
      saveJson(STORAGE_KEYS.USER, state.user);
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
    const [orders, storeData] = await Promise.all([
      apiFetch("/api/orders?active_only=true"),
      apiFetch("/api/store"),
    ]);
    state.store = { ...state.store, ...storeData };

    if (typeof syncBrandMetadataToDocument === "function") {
      syncBrandMetadataToDocument();
    }

    const maxQueue = orders.reduce((max, o) => Math.max(max, o.queue_number || 0), 0);
    if (state.lastMaxQueue > 0 && maxQueue > state.lastMaxQueue) {
      const newestOrder = orders.find((o) => o.queue_number === maxQueue) || orders[orders.length - 1];
      if (newestOrder) triggerIncomingOrderAlert(newestOrder);
    }
    state.lastMaxQueue = Math.max(state.lastMaxQueue, maxQueue);
    state.kitchenOrders = orders;
  } catch (err) {
    console.error("Gagal memuat antrean dapur:", err);
  }
}

async function fetchAdminPaymentProofs() {
  state.isLoadingPaymentProofs = true;
  try {
    const response = await apiFetch("/api/admin/payment-proofs");
    const proofs = Array.isArray(response)
      ? response
      : Array.isArray(response && response.items)
      ? response.items
      : [];
    state.adminPaymentProofs = proofs;
    state.adminPaymentProofsSummary = {
      total_files: Number(response && response.total_files) || proofs.length,
      total_size_bytes: Number(response && (response.total_bytes ?? response.total_size_bytes)) || 0,
      orphan_count: Number(response && (response.orphan_files ?? response.orphan_count)) || 0,
    };
    return proofs;
  } finally {
    state.isLoadingPaymentProofs = false;
  }
}

async function fetchAdminData() {
  try {
    const [
      finance,
      orders,
      staff,
      menus,
      store,
      vouchers,
      customers,
      paymentProofs,
    ] = await Promise.all([
      apiFetch("/api/admin/finance"),
      apiFetch("/api/orders"),
      apiFetch("/api/admin/staff"),
      apiFetch("/api/menus"),
      apiFetch("/api/store"),
      apiFetch("/api/admin/vouchers"),
      apiFetch("/api/admin/customers"),
      fetchAdminPaymentProofs(),
    ]);
    state.finance = finance;
    state.orders = orders;
    state.staffList = staff;
    state.menus = menus;
    state.store = { ...state.store, ...store };
    state.vouchersList = vouchers;
    state.customersList = customers;
    state.adminPaymentProofs = paymentProofs;
    state.qrisUrlDraft = state.store.qris_image_url || "";
    state.stampStickerUrlDraft = state.store.stamp_sticker_url || "";
    state.notifSoundDraft = state.store.notif_sound || "chime";
    state.customerNotifSoundDraft = state.store.customer_notif_sound || "bell";

    if (typeof syncBrandMetadataToDocument === "function") {
      syncBrandMetadataToDocument();
    }
  } catch (err) {
    console.error("Gagal memuat data admin:", err);
  }
}

async function refreshRouteData(options = {}) {
  const background = Boolean(options && options.background);

  if (state.route === "customer") {
    await fetchStoreAndMenus();
    await fetchCustomerOrders();
  } else if (state.route === "dapur") {
    await fetchKitchenData();
  } else if (state.route === "admin") {
    await fetchAdminData();
  }

  // Refresh otomatis (background) tidak boleh menghapus isian form yang sedang dikerjakan.
  // Data tetap diperbarui di state; layar digambar ulang pada kesempatan berikutnya.
  if (background && typeof isUserActivelyTypingInForm === "function" && isUserActivelyTypingInForm()) {
    return;
  }
  render();
}