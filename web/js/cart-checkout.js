/* Modul ini mengelola keranjang, varian menu, multi-voucher, dan alur pembayaran. */

/* ==================== VARIAN MENU TERSTRUKTUR (OPSI B) ==================== */

function parseMenuVariants(menu) {
  if (!menu) return [];
  if (Array.isArray(menu.variants)) return menu.variants;
  const raw = String(menu.variants_json || "").trim();
  if (!raw || raw === "[]") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((g) => ({
        name: String(g && g.name ? g.name : "").trim(),
        required: Boolean(g && g.required),
        options: Array.isArray(g && g.options)
          ? g.options
              .map((o) => ({
                label: String(o && o.label ? o.label : "").trim(),
                price_delta: Math.max(0, Number(o && o.price_delta ? o.price_delta : 0)),
              }))
              .filter((o) => o.label.length > 0)
          : [],
      }))
      .filter((g) => g.name.length > 0 && g.options.length > 0);
  } catch {
    return [];
  }
}

function menuHasVariants(menu) {
  return parseMenuVariants(menu).length > 0;
}

function getCartEntryUnitPrice(entry) {
  if (!entry || !entry.menu) return 0;
  return Math.max(0, Number(entry.menu.price || 0) + Number(entry.variant_extra_price || 0));
}

function getMenuTotalCartQty(menuId) {
  const targetId = Number(menuId);
  return getCartEntries().reduce(
    (sum, item) => (Number(item.menu && item.menu.id) === targetId ? sum + item.quantity : sum),
    0
  );
}

function buildVariantSelectionMeta(menu, selectedMap = {}) {
  const groups = parseMenuVariants(menu);
  let extraPrice = 0;
  const labels = [];
  const keyParts = [];

  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const group = groups[gIdx];
    const optIdx = selectedMap[gIdx];
    const hasChoice =
      optIdx !== undefined && optIdx !== null && optIdx !== "" && Number.isInteger(Number(optIdx));
    const chosenOpt = hasChoice ? group.options[Number(optIdx)] : null;

    if (!chosenOpt) {
      if (group.required) {
        return {
          valid: false,
          missingGroupName: group.name,
          extraPrice: 0,
          summary: "",
          key: "",
        };
      }
      continue;
    }

    const delta = Math.max(0, Number(chosenOpt.price_delta || 0));
    extraPrice += delta;
    labels.push(`${group.name}: ${chosenOpt.label}`);
    keyParts.push(`${gIdx}:${Number(optIdx)}`);
  }

  return {
    valid: true,
    missingGroupName: "",
    extraPrice,
    summary: labels.join(", "),
    key: keyParts.join("|"),
  };
}

function openVariantModal(menuId, existingCartKey = null) {
  const menu = state.menus.find((m) => m.id === Number(menuId));
  if (!menu) return;
  const groups = parseMenuVariants(menu);
  if (groups.length === 0) {
    updateCartQty(menu.id, 1);
    return;
  }

  const existingEntry = existingCartKey ? state.cart[existingCartKey] : null;
  const initialSelections = {};

  if (existingEntry && existingEntry.selected_variants) {
    Object.assign(initialSelections, existingEntry.selected_variants);
  } else {
    // Otomatis pilih opsi pertama pada grup wajib agar pelanggan bisa langsung pesan atau ubah pilihan
    groups.forEach((g, idx) => {
      if (g.required && g.options.length > 0) {
        initialSelections[idx] = 0;
      }
    });
  }

  state.variantModal = {
    menuId: menu.id,
    existingCartKey: existingCartKey || null,
    selections: initialSelections,
    quantity: existingEntry ? existingEntry.quantity : 1,
    itemNotes: existingEntry ? existingEntry.item_notes || "" : "",
  };
  render();
}

function closeVariantModal() {
  state.variantModal = null;
  render();
}

function selectVariantOption(groupIdx, optionIdx) {
  if (!state.variantModal) return;
  const menu = state.menus.find((m) => m.id === Number(state.variantModal.menuId));
  const groups = parseMenuVariants(menu);
  const group = groups[groupIdx];
  if (!group) return;

  const currentVal = state.variantModal.selections[groupIdx];
  if (!group.required && Number(currentVal) === Number(optionIdx)) {
    delete state.variantModal.selections[groupIdx];
  } else {
    state.variantModal.selections[groupIdx] = Number(optionIdx);
  }
  render();
}

function adjustVariantModalQty(delta) {
  if (!state.variantModal) return;
  const menu = state.menus.find((m) => m.id === Number(state.variantModal.menuId));
  if (!menu) return;

  const existingQtyOnOtherRows = getCartEntries().reduce((sum, entry) => {
    const key = entry.cart_key || String(entry.menu.id);
    if (entry.menu.id === menu.id && key !== state.variantModal.existingCartKey) {
      return sum + entry.quantity;
    }
    return sum;
  }, 0);

  const maxAllowed = Math.max(1, Number(menu.daily_quota || 0) - existingQtyOnOtherRows);
  const nextQty = Math.max(1, Number(state.variantModal.quantity || 1) + delta);
  if (nextQty > maxAllowed) {
    showToast(`Maksimal sisa kuota ${menu.daily_quota} porsi`);
    return;
  }
  state.variantModal.quantity = nextQty;
  render();
}

function confirmVariantModal() {
  if (!state.variantModal) return;
  const menu = state.menus.find((m) => m.id === Number(state.variantModal.menuId));
  if (!menu) {
    closeVariantModal();
    return;
  }

  const meta = buildVariantSelectionMeta(menu, state.variantModal.selections);
  if (!meta.valid) {
    showToast(`Pilih varian "${meta.missingGroupName}" terlebih dahulu`);
    return;
  }

  const targetKey = meta.key ? `${menu.id}::${meta.key}` : String(menu.id);
  const desiredQty = Math.max(1, Number(state.variantModal.quantity || 1));
  const noteClean = String(state.variantModal.itemNotes || "").trim();

  // Hitung total porsi menu ini di keranjang (kecuali baris yang sedang diedit)
  const otherRowsQty = getCartEntries().reduce((sum, entry) => {
    const key = entry.cart_key || String(entry.menu.id);
    if (entry.menu.id === menu.id && key !== state.variantModal.existingCartKey && key !== targetKey) {
      return sum + entry.quantity;
    }
    return sum;
  }, 0);

  const existingSameVariantQty =
    state.variantModal.existingCartKey !== targetKey && state.cart[targetKey]
      ? Number(state.cart[targetKey].quantity || 0)
      : 0;

  const totalAfter = otherRowsQty + existingSameVariantQty + desiredQty;
  if (totalAfter > Number(menu.daily_quota || 0)) {
    showToast(`Maksimal sisa kuota ${menu.daily_quota} porsi`);
    return;
  }

  if (state.variantModal.existingCartKey && state.variantModal.existingCartKey !== targetKey) {
    delete state.cart[state.variantModal.existingCartKey];
  }

  state.cart[targetKey] = {
    cart_key: targetKey,
    menu,
    quantity: existingSameVariantQty + desiredQty,
    item_notes: noteClean,
    variant_key: meta.key,
    variant_summary: meta.summary,
    variant_extra_price: meta.extraPrice,
    selected_variants: { ...state.variantModal.selections },
  };

  saveJson(STORAGE_KEYS.CART, state.cart);
  window.__cartJustAdded = { delta: desiredQty, at: Date.now() };
  state.variantModal = null;

  syncAutoAndSelectedVouchers();
  const { total } = getCartTotals();
  if (state.checkoutCashMode === "exact") {
    state.checkoutCashAmount = total;
  }
  render();
}

/* ==================== LOGIKA KERANJANG, MULTI-VOUCHER & CHECKOUT ==================== */

function getCartEntries() {
  return Object.entries(state.cart || {})
    .filter(([, entry]) => entry && entry.menu && entry.quantity > 0)
    .map(([key, entry]) => ({
      ...entry,
      cart_key: entry.cart_key || key,
    }));
}

function getBaseSubtotal() {
  return getCartEntries().reduce(
    (sum, item) => sum + getCartEntryUnitPrice(item) * item.quantity,
    0
  );
}

function getVoucherByCode(codeRaw) {
  const target = String(codeRaw || "").trim().toUpperCase();
  if (!target) return null;
  const list = Array.isArray(state.autoVouchers) ? state.autoVouchers : [];
  return list.find((v) => v && String(v.code || "").trim().toUpperCase() === target) || null;
}

function isVoucherEligibleForSubtotal(v, subtotal) {
  if (!v || !v.is_active) return false;
  if (subtotal <= 0) return false;
  if (v.daily_limit > 0 && Number(v.remaining_today) <= 0) return false;
  if (subtotal < Number(v.min_order || 0)) return false;
  return true;
}

function getCartQtyTotal() {
  return getCartEntries().reduce((sum, item) => sum + item.quantity, 0);
}

// Voucher kelipatan: jumlah kelipatan = subtotal / minimal order (dibulatkan ke bawah),
// maksimal sebanyak porsi di keranjang, dibatasi sisa kuota hari ini.
// Contoh min. order 13.000: subtotal 24.000 = 1x, subtotal 26.000 = 2x.
// Jika minimal order 0, kelipatan mengikuti jumlah porsi.
function getVoucherUnits(v, qty, subtotal) {
  if (!v || !v.multiply_by_qty || v.discount_type === "percent") return 1;
  const qtyCount = Math.max(1, Number(qty) || 1);
  const minOrder = Number(v.min_order || 0);
  let units =
    minOrder > 0
      ? Math.floor(Math.max(0, Number(subtotal) || 0) / minOrder)
      : qtyCount;
  units = Math.max(1, Math.min(units, qtyCount));
  if (Number(v.daily_limit) > 0) {
    units = Math.min(units, Math.max(1, Number(v.remaining_today) || 1));
  }
  return units;
}

function getVoucherDiscount(v, subtotal, qty = getCartQtyTotal()) {
  const rawDiscount =
    v.discount_type === "percent"
      ? Math.floor((subtotal * Number(v.discount_value || 0)) / 100)
      : Number(v.discount_value || 0) * getVoucherUnits(v, qty, subtotal);
  return Math.max(0, Math.min(rawDiscount, subtotal));
}

function computeBreakdownForSelectedCodes(codes, subtotal) {
  const cleanCodes = [];
  const seen = new Set();
  for (const raw of codes || []) {
    const c = String(raw || "").trim().toUpperCase();
    if (c && !seen.has(c)) {
      seen.add(c);
      cleanCodes.push(c);
    }
  }

  let remaining = Math.max(0, subtotal);
  let totalDiscount = 0;
  const breakdown = [];

  for (const code of cleanCodes) {
    const v = getVoucherByCode(code);
    if (!v || !isVoucherEligibleForSubtotal(v, remaining) || remaining <= 0) {
      continue;
    }
    const subtotalBeforeVoucher = remaining;
    const capped = getVoucherDiscount(v, remaining);
    remaining = Math.max(0, remaining - capped);
    totalDiscount += capped;
    breakdown.push({
      code: v.code,
      description: v.description || "",
      discount_type: v.discount_type,
      discount_value: v.discount_value,
      min_order: v.min_order || 0,
      auto_apply: Boolean(v.auto_apply),
      multiply_by_qty: Boolean(v.multiply_by_qty),
      units: getVoucherUnits(v, getCartQtyTotal(), subtotalBeforeVoucher),
      owner_user_id: v.owner_user_id || "",
      discount_amount: capped,
    });
  }

  return {
    breakdown,
    totalDiscount,
    codes: breakdown.map((b) => b.code),
  };
}

function syncAutoAndSelectedVouchers() {
  const subtotal = getBaseSubtotal();
  if (subtotal <= 0) {
    state.selectedVoucherCodes = [];
    state.appliedVoucher = null;
    state.voucherManuallyRemoved = false;
    return;
  }

  const autoList = Array.isArray(state.autoVouchers) ? state.autoVouchers : [];
  const selectedCodes = Array.isArray(state.selectedVoucherCodes)
    ? [...new Set(state.selectedVoucherCodes.map((code) => String(code || "").trim().toUpperCase()).filter(Boolean))]
    : [];
  const nextSelected = [];
  let remaining = subtotal;

  for (const code of selectedCodes) {
    const v = getVoucherByCode(code);
    if (!v || !isVoucherEligibleForSubtotal(v, remaining)) continue;
    nextSelected.push(code);
    remaining = Math.max(0, remaining - getVoucherDiscount(v, remaining));
  }

  // Jika belum di-reset manual, otomatis centang voucher yang berstatus auto_apply & memenuhi syarat.
  if (!state.voucherManuallyRemoved) {
    for (const v of autoList) {
      if (v && v.auto_apply && isVoucherEligibleForSubtotal(v, remaining)) {
        const upper = String(v.code || "").trim().toUpperCase();
        if (upper && !nextSelected.includes(upper)) {
          nextSelected.push(upper);
          remaining = Math.max(0, remaining - getVoucherDiscount(v, remaining));
        }
      }
    }
  }

  state.selectedVoucherCodes = nextSelected;
  const calc = computeBreakdownForSelectedCodes(nextSelected, subtotal);

  if (calc.breakdown.length > 0) {
    state.appliedVoucher = {
      code: calc.codes.join(", "),
      codes: calc.codes,
      items: calc.breakdown,
      discount_amount: calc.totalDiscount,
      auto_applied: calc.breakdown.some((b) => b.auto_apply),
    };
  } else {
    state.appliedVoucher = null;
  }
}

function evaluateAutoVoucherForCart() {
  syncAutoAndSelectedVouchers();
}

function toggleVoucherChecklistCode(codeRaw, isChecked) {
  const code = String(codeRaw || "").trim().toUpperCase();
  if (!code) return;
  const subtotal = getBaseSubtotal();
  const v = getVoucherByCode(code);

  const current = new Set(
    (state.selectedVoucherCodes || []).map((c) => String(c || "").trim().toUpperCase())
  );

  if (isChecked) {
    const currentBreakdown = computeBreakdownForSelectedCodes(Array.from(current), subtotal);
    const remaining = Math.max(0, subtotal - currentBreakdown.totalDiscount);
    if (v && !isVoucherEligibleForSubtotal(v, remaining)) {
      showToast(`Minimal belanja ${formatRupiah(v.min_order || 0)} untuk memakai ${code}`);
      render();
      return;
    }
    current.add(code);
    state.voucherManuallyRemoved = false;
  } else {
    current.delete(code);
    if (current.size === 0) {
      state.voucherManuallyRemoved = true;
    }
  }

  state.selectedVoucherCodes = Array.from(current);
  syncAutoAndSelectedVouchers();

  const { total } = getCartTotals();
  if (state.checkoutCashMode === "exact") {
    state.checkoutCashAmount = total;
  }
  render();
}

function getCartTotals() {
  const entries = getCartEntries();
  const base = entries.reduce(
    (acc, item) => {
      acc.count += item.quantity;
      acc.subtotal += getCartEntryUnitPrice(item) * item.quantity;
      return acc;
    },
    { count: 0, subtotal: 0 }
  );

  const calc = computeBreakdownForSelectedCodes(state.selectedVoucherCodes || [], base.subtotal);
  const discount = Math.min(calc.totalDiscount, base.subtotal);
  const finalTotal = Math.max(0, base.subtotal - discount);

  return {
    count: base.count,
    subtotal: base.subtotal,
    discount,
    total: finalTotal,
    voucherBreakdown: calc.breakdown,
  };
}

function syncCheckoutAddressFromSaved(savedAddr) {
  const raw = String(savedAddr || "").trim();
  if (raw) {
    state.checkoutAddress = raw;
    return;
  }
  const localSaved = String(localStorage.getItem(STORAGE_KEYS.SAVED_DELIVERY_ADDRESS) || "").trim();
  if (localSaved) {
    state.checkoutAddress = localSaved;
  }
}

async function openCheckout() {
  const entries = getCartEntries();
  if (entries.length === 0) {
    showToast("Keranjang masih kosong");
    return;
  }

  try {
    state.autoVouchers = await fetchAvailableVouchersForCurrentUser();
  } catch {
    // Pertahankan daftar voucher terakhir jika pembaruan gagal sementara.
  }
  syncAutoAndSelectedVouchers();

  state.checkoutName = state.user ? state.user.name : state.checkoutName || "";
  state.checkoutPhone = state.user ? state.user.phone : state.checkoutPhone || "";
  syncCheckoutAddressFromSaved(state.user ? state.user.default_address : "");

  if (!state.checkoutPickupNote) {
    state.checkoutPickupNote = "Ambil di Tempat";
  }

  const { total } = getCartTotals();
  if (state.checkoutCashMode === "exact" || state.checkoutCashAmount < total) {
    state.checkoutCashAmount = total;
  }

  state.checkoutOpen = true;
  render();
}

function closeCheckout() {
  state.checkoutOpen = false;
  render();
}

function finalizeCartMutation() {
  saveJson(STORAGE_KEYS.CART, state.cart);
  syncAutoAndSelectedVouchers();

  const { count, total } = getCartTotals();
  if (count === 0 && state.checkoutOpen) {
    state.checkoutOpen = false;
    state.selectedVoucherCodes = [];
    state.appliedVoucher = null;
  }

  if (state.checkoutCashMode === "exact") {
    state.checkoutCashAmount = total;
  }

  render();
}

function updateCartItemQty(cartKey, delta) {
  const key = String(cartKey || "");
  const current = state.cart[key];
  if (!current || !current.menu) return;

  const liveMenu = state.menus.find((m) => m.id === current.menu.id) || current.menu;
  const nextQty = current.quantity + delta;

  if (nextQty <= 0) {
    delete state.cart[key];
  } else {
    const totalMenuQty = getMenuTotalCartQty(liveMenu.id) + delta;
    if (totalMenuQty > Number(liveMenu.daily_quota || 0)) {
      showToast(`Maksimal sisa kuota ${liveMenu.daily_quota} porsi`);
      return;
    }
    state.cart[key] = {
      ...current,
      menu: liveMenu,
      quantity: nextQty,
    };
    if (delta > 0) {
      window.__cartJustAdded = { delta, at: Date.now() };
    }
  }

  finalizeCartMutation();
}

function updateCartQty(menuIdOrKey, delta) {
  const keyStr = String(menuIdOrKey);
  if (state.cart[keyStr]) {
    updateCartItemQty(keyStr, delta);
    return;
  }

  const menu = state.menus.find((m) => m.id === Number(menuIdOrKey));
  if (!menu) return;

  // Jika menu memiliki varian terstruktur, arahkan penambahan ke modal pilih varian
  if (menuHasVariants(menu)) {
    if (delta > 0) {
      openVariantModal(menu.id);
    } else {
      const matchingKeys = Object.keys(state.cart).filter(
        (k) => state.cart[k] && state.cart[k].menu && state.cart[k].menu.id === menu.id
      );
      if (matchingKeys.length > 0) {
        updateCartItemQty(matchingKeys[matchingKeys.length - 1], delta);
      }
    }
    return;
  }

  const current = state.cart[menu.id] || {
    cart_key: String(menu.id),
    menu,
    quantity: 0,
    item_notes: "",
    variant_key: "",
    variant_summary: "",
    variant_extra_price: 0,
  };
  const nextQty = current.quantity + delta;

  if (nextQty <= 0) {
    delete state.cart[menu.id];
  } else {
    if (nextQty > menu.daily_quota) {
      showToast(`Maksimal sisa kuota ${menu.daily_quota} porsi`);
      return;
    }
    state.cart[menu.id] = {
      ...current,
      cart_key: String(menu.id),
      menu,
      quantity: nextQty,
    };
    if (delta > 0) {
      window.__cartJustAdded = { delta, at: Date.now() };
    }
  }

  finalizeCartMutation();
}

function updateCartNote(cartKeyOrMenuId, noteText) {
  const key = String(cartKeyOrMenuId);
  if (state.cart[key]) {
    state.cart[key].item_notes = noteText;
    saveJson(STORAGE_KEYS.CART, state.cart);
  }
}

async function applyVoucherCode() {
  const code = (state.voucherCodeInput || "").trim().toUpperCase();
  if (!code) {
    showToast("Masukkan kode voucher terlebih dahulu");
    return;
  }
  const { subtotal } = getCartTotals();
  const nextCodes = Array.from(
    new Set([...(state.selectedVoucherCodes || []).map((c) => c.toUpperCase()), code])
  );

  try {
    await apiFetch("/api/vouchers/validate", {
      method: "POST",
      body: JSON.stringify({ codes: nextCodes, subtotal, total_qty: getCartQtyTotal() }),
    });

    // Pastikan voucher valid tercatat di state.autoVouchers agar bisa diceklis/dihitung konsisten
    try {
      state.autoVouchers = await fetchAvailableVouchersForCurrentUser();
    } catch {
      // Abaikan jika gagal refresh
    }

    state.voucherManuallyRemoved = false;
    state.selectedVoucherCodes = nextCodes;
    state.voucherCodeInput = "";
    syncAutoAndSelectedVouchers();

    const { total, discount } = getCartTotals();
    if (state.checkoutCashMode === "exact") {
      state.checkoutCashAmount = total;
    }
    showToast(`Voucher ${code} ditambahkan! Total hemat ${formatRupiah(discount)}`);
    render();
  } catch (err) {
    showToast(err.message);
    render();
  }
}

function removeAppliedVoucher() {
  state.selectedVoucherCodes = [];
  state.appliedVoucher = null;
  state.voucherCodeInput = "";
  state.voucherManuallyRemoved = true;
  const { total } = getCartTotals();
  if (state.checkoutCashMode === "exact") {
    state.checkoutCashAmount = total;
  }
  render();
}

function reorderFromHistory(orderId) {
  const targetOrder = state.orders.find((o) => o.id === orderId);
  if (!targetOrder) return;

  let addedAny = false;
  targetOrder.items.forEach((it, idx) => {
    const liveMenu = state.menus.find((m) => m.id === it.menu_id);
    if (liveMenu && liveMenu.is_available && liveMenu.daily_quota > 0) {
      const alreadyInCart = getMenuTotalCartQty(liveMenu.id);
      const remainingQuota = Math.max(0, Number(liveMenu.daily_quota || 0) - alreadyInCart);
      if (remainingQuota <= 0) return;

      const safeQty = Math.min(it.quantity, remainingQuota);
      const inferredExtra = Math.max(0, Number(it.unit_price || 0) - Number(liveMenu.price || 0));
      const cartKey =
        inferredExtra > 0 || it.item_notes
          ? `${liveMenu.id}::reorder-${idx}`
          : String(liveMenu.id);

      state.cart[cartKey] = {
        cart_key: cartKey,
        menu: liveMenu,
        quantity: safeQty,
        item_notes: it.item_notes || "",
        variant_key: inferredExtra > 0 ? `reorder-${idx}` : "",
        variant_summary: "",
        variant_extra_price: inferredExtra,
      };
      addedAny = true;
    }
  });

  if (addedAny) {
    saveJson(STORAGE_KEYS.CART, state.cart);
    state.voucherManuallyRemoved = false;
    syncAutoAndSelectedVouchers();
    state.activeTab = "home";
    openCheckout();
    showToast("Menu dimasukkan kembali ke keranjang!");
  } else {
    showToast("Maaf, stok menu pada pesanan ini sedang habis.");
  }
}

function formatOrderItemCombinedNotes(entry) {
  const variantText = String(entry.variant_summary || "").trim();
  const userNote = String(entry.item_notes || "").trim();
  if (variantText && userNote) {
    return `[${variantText}] ${userNote}`;
  }
  if (variantText) {
    return `[${variantText}]`;
  }
  return userNote;
}

async function handleCheckoutSubmit(event) {
  event.preventDefault();
  const entries = getCartEntries();
  if (entries.length === 0) {
    showToast("Keranjang masih kosong");
    return;
  }

  const customerName = state.checkoutName.trim();
  const customerPhone = state.checkoutPhone.trim();
  if (!customerName) {
    showToast("Nama pemesan wajib diisi");
    return;
  }

  let finalLocation = "";
  if (state.orderMode === "delivery") {
    finalLocation = String(state.checkoutAddress || "").trim();
    if (!finalLocation) {
      showToast("Alamat pengantaran wajib diisi (contoh: Blok G12 No 13)");
      return;
    }
  } else {
    finalLocation = state.checkoutPickupNote.trim() || "Ambil di Tempat";
  }

  const { total, voucherBreakdown } = getCartTotals();
  let cashTendered = 0;
  if (state.checkoutPaymentMethod === "cash") {
    cashTendered = state.checkoutCashMode === "exact" ? total : Number(state.checkoutCashAmount || 0);
    if (cashTendered < total) {
      showToast(`Nominal uang tunai kurang dari total (${formatRupiah(total)})`);
      return;
    }
  }

  const submitBtn = event.target.querySelector("button[type='submit']");
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Memproses Pesanan...";
  }

  const selectedCodesToSend = voucherBreakdown.map((b) => b.code);

  try {
    const createdOrder = await apiFetch("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        user_id: state.user ? state.user.id : null,
        customer_name: customerName,
        customer_phone: customerPhone,
        delivery_location: finalLocation,
        order_mode: state.orderMode,
        payment_method: state.checkoutPaymentMethod,
        voucher_code: selectedCodesToSend.join(", "),
        voucher_codes: selectedCodesToSend,
        cash_tendered: cashTendered,
        notes: state.checkoutNotes.trim(),
        items: entries.map((e) => ({
          menu_id: e.menu.id,
          quantity: e.quantity,
          item_notes: formatOrderItemCombinedNotes(e),
          variant_extra_price: Number(e.variant_extra_price || 0),
        })),
      }),
    });

    if (state.orderMode === "delivery" && finalLocation) {
      state.checkoutAddress = finalLocation;
      try {
        localStorage.setItem(STORAGE_KEYS.SAVED_DELIVERY_ADDRESS, finalLocation);
      } catch {
        // Abaikan jika penyimpanan browser dibatasi.
      }

      if (
        state.user &&
        state.user.id &&
        state.user.session_token &&
        String(state.user.default_address || "").trim() !== finalLocation
      ) {
        try {
          const updatedUser = await apiFetch(`/api/users/${encodeURIComponent(state.user.id)}`, {
            method: "PUT",
            body: JSON.stringify({
              name: state.user.name,
              default_address: finalLocation,
              pin: null,
            }),
          });
          state.user = { ...updatedUser, session_token: state.user.session_token };
          saveJson(STORAGE_KEYS.USER, state.user);
        } catch {
          // Alamat tetap tersimpan di transaksi dan penyimpanan lokal perangkat.
        }
      }
    }

    if (!state.user) {
      state.guestOrderIds = [createdOrder.id, ...state.guestOrderIds].slice(0, 40);
      saveJson(STORAGE_KEYS.GUEST_ORDERS, state.guestOrderIds);
    }

    state.cart = {};
    saveJson(STORAGE_KEYS.CART, state.cart);
    state.selectedVoucherCodes = [];
    state.appliedVoucher = null;
    state.voucherManuallyRemoved = false;
    state.voucherCodeInput = "";
    state.checkoutNotes = "";
    state.checkoutOpen = false;
    state.activeTab = "history";

    if (createdOrder.payment_method === "qris") {
      state.qrisModalOrder = createdOrder;
    }

    showToast(`Pesanan terkirim! Nomor Antrean #${String(createdOrder.queue_number).padStart(2, "0")}`);
    await refreshRouteData();

    if (typeof enableCustomerOrderNotifications === "function") {
      enableCustomerOrderNotifications([createdOrder.id], { silent: true }).catch((err) => {
        console.warn("Langganan notifikasi pelanggan belum aktif:", err);
      });
    }
  } catch (err) {
    if (err.code === "VOUCHER_EXHAUSTED" || err.message.toLowerCase().includes("voucher")) {
      state.selectedVoucherCodes = [];
      state.appliedVoucher = null;
      state.voucherCodeInput = "";
      try {
        state.autoVouchers = await fetchAvailableVouchersForCurrentUser();
      } catch {
        state.autoVouchers = [];
      }
      syncAutoAndSelectedVouchers();
      const { total: updatedTotal } = getCartTotals();
      if (state.checkoutCashMode === "exact") {
        state.checkoutCashAmount = updatedTotal;
      }
      showToast(`⚠️ ${err.message}`);
      render();
    } else {
      showToast(err.message);
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Kirim Pesanan Sekarang";
    }
  }
}

async function downloadQrisImage() {
  const url = state.store.qris_image_url;
  if (!url) {
    showToast("Gambar QRIS belum diunggah oleh Admin.");
    return;
  }
  try {
    const response = await fetch(url);
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = "QRIS-Hanin-Cooking.png";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);
    showToast("Gambar QRIS berhasil diunduh!");
  } catch {
    window.open(url, "_blank");
  }
}

/* ==================== BUKTI PEMBAYARAN QRIS (DRAG & DROP, GALERI & PREVIEW) ==================== */

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Gagal membaca file gambar"));
    reader.readAsDataURL(file);
  });
}

async function prepareProofImageFile(file) {
  if (!file) throw new Error("Pilih file gambar terlebih dahulu");
  const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
  const fileType = String(file.type || "").toLowerCase();
  if (fileType && !allowedTypes.includes(fileType)) {
    throw new Error("Format bukti harus JPG, PNG, atau WEBP");
  }

  // Jika ukuran <= 1.5 MB, langsung pakai file asli tanpa kompresi ulang
  if (file.size <= 1.5 * 1024 * 1024) {
    return file;
  }

  // Kompres foto kamera HP berukuran besar agar pasti di bawah batas 5 MB server
  try {
    const dataUrl = await fileToDataUrl(file);
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gambar tidak dapat diproses"));
      el.src = dataUrl;
    });

    const maxDim = 1600;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85)
    );
    if (!blob) return file;

    const compressedFile = new File([blob], "bukti-qris.jpg", { type: "image/jpeg" });
    if (compressedFile.size > 5 * 1024 * 1024) {
      throw new Error("Ukuran foto masih terlalu besar (maksimal 5 MB)");
    }
    return compressedFile;
  } catch (err) {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error(err.message || "Ukuran bukti pembayaran maksimal 5 MB");
    }
    return file;
  }
}

async function uploadQrisProofFile(orderId, rawFile) {
  if (!orderId || !rawFile) return;
  if (state.uploadingProofOrderId === orderId) return;

  state.uploadingProofOrderId = orderId;
  state.qrisProofDragOver = null;
  render();

  try {
    const readyFile = await prepareProofImageFile(rawFile);
    let updatedOrder = null;

    if (typeof uploadOrderPaymentProof === "function") {
      updatedOrder = await uploadOrderPaymentProof(orderId, readyFile);
    } else {
      const dataBase64 = await fileToDataUrl(readyFile);
      updatedOrder = await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/payment-proof`, {
        method: "POST",
        body: JSON.stringify({ data_base64: dataBase64 }),
      });
    }

    if (updatedOrder && updatedOrder.id) {
      if (state.qrisModalOrder && state.qrisModalOrder.id === updatedOrder.id) {
        state.qrisModalOrder = updatedOrder;
      }
      if (Array.isArray(state.orders)) {
        const idx = state.orders.findIndex((o) => o.id === updatedOrder.id);
        if (idx >= 0) {
          state.orders[idx] = updatedOrder;
        }
      }
    }

    showToast("Bukti pembayaran QRIS berhasil dikirim! Menunggu konfirmasi kasir/dapur.");
    if (typeof refreshRouteData === "function") {
      await refreshRouteData();
    }
  } catch (err) {
    showToast(err.message || "Gagal mengunggah bukti pembayaran");
  } finally {
    state.uploadingProofOrderId = null;
    render();
  }
}

async function handleQrisProofFileChange(event, orderId) {
  const file = event && event.target && event.target.files ? event.target.files[0] : null;
  if (!file) return;
  try {
    await uploadQrisProofFile(orderId, file);
  } finally {
    if (event && event.target) {
      event.target.value = "";
    }
  }
}

function handleQrisProofDragOver(event, orderId) {
  event.preventDefault();
  event.stopPropagation();
  if (state.qrisProofDragOver !== orderId) {
    state.qrisProofDragOver = orderId;
    render();
  }
}

function handleQrisProofDragLeave(event) {
  event.preventDefault();
  event.stopPropagation();
  if (state.qrisProofDragOver !== null) {
    state.qrisProofDragOver = null;
    render();
  }
}

async function handleQrisProofDrop(event, orderId) {
  event.preventDefault();
  event.stopPropagation();
  state.qrisProofDragOver = null;
  const files = event.dataTransfer && event.dataTransfer.files ? event.dataTransfer.files : null;
  const file = files && files.length > 0 ? files[0] : null;
  if (!file) {
    render();
    return;
  }
  await uploadQrisProofFile(orderId, file);
}

async function openPaymentProofPreview(orderId, meta = {}) {
  if (!orderId) return;

  // Bersihkan blob URL sebelumnya jika ada
  if (
    state.paymentProofPreview &&
    typeof state.paymentProofPreview.imageUrl === "string" &&
    state.paymentProofPreview.imageUrl.startsWith("blob:")
  ) {
    URL.revokeObjectURL(state.paymentProofPreview.imageUrl);
  }

  const matchedOrder =
    (Array.isArray(state.orders) && state.orders.find((o) => o.id === orderId)) ||
    (Array.isArray(state.kitchenOrders) && state.kitchenOrders.find((o) => o.id === orderId)) ||
    (state.qrisModalOrder && state.qrisModalOrder.id === orderId ? state.qrisModalOrder : null);

  state.paymentProofPreviewOrder = matchedOrder || null;
  state.paymentProofPreview = {
    orderId,
    queueNumber: meta.queueNumber ?? (matchedOrder ? matchedOrder.queue_number : null),
    customerName: meta.customerName || (matchedOrder ? matchedOrder.customer_name : ""),
    totalAmount: meta.totalAmount ?? (matchedOrder ? matchedOrder.total_amount : null),
    paymentStatus: meta.paymentStatus || (matchedOrder ? matchedOrder.payment_status : ""),
    uploadedAt: meta.uploadedAt || (matchedOrder ? matchedOrder.payment_proof_at : ""),
    loading: true,
    error: "",
    imageUrl: "",
  };
  render();

  try {
    const headers = {};
    if (state.user && state.user.session_token) {
      headers.Authorization = `Bearer ${state.user.session_token}`;
    }

    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/payment-proof`, {
      method: "GET",
      headers,
      cache: "no-store",
    });

    if (!res.ok) {
      let msg = "Bukti pembayaran tidak dapat dimuat";
      try {
        const errBody = await res.json();
        if (errBody && errBody.error) msg = errBody.error;
      } catch {
        // Abaikan jika respons bukan JSON
      }
      throw new Error(msg);
    }

    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);

    // Pastikan modal masih terbuka untuk orderId yang sama
    if (!state.paymentProofPreview || state.paymentProofPreview.orderId !== orderId) {
      URL.revokeObjectURL(blobUrl);
      return;
    }

    state.paymentProofPreview = {
      ...state.paymentProofPreview,
      loading: false,
      error: "",
      imageUrl: blobUrl,
    };
    render();
  } catch (err) {
    if (!state.paymentProofPreview || state.paymentProofPreview.orderId !== orderId) return;
    state.paymentProofPreview = {
      ...state.paymentProofPreview,
      loading: false,
      error: err.message || "Gagal memuat gambar bukti pembayaran",
      imageUrl: "",
    };
    render();
  }
}

function closePaymentProofPreview() {
  if (
    state.paymentProofPreview &&
    typeof state.paymentProofPreview.imageUrl === "string" &&
    state.paymentProofPreview.imageUrl.startsWith("blob:")
  ) {
    URL.revokeObjectURL(state.paymentProofPreview.imageUrl);
  }
  state.paymentProofPreview = null;
  state.paymentProofPreviewOrder = null;
  render();
}

async function ensureAdminPaymentProofsLoaded() {
  if (typeof fetchAdminPaymentProofs === "function") {
    return await fetchAdminPaymentProofs();
  }
  const data = await apiFetch("/api/admin/payment-proofs", { method: "GET" });
  state.adminPaymentProofs = data;
  render();
  return data;
}

async function removeSingleAdminPaymentProof(orderId) {
  if (!orderId) return;
  try {
    if (typeof deleteAdminPaymentProof === "function") {
      await deleteAdminPaymentProof(orderId);
    } else {
      await apiFetch(`/api/admin/payment-proofs/${encodeURIComponent(orderId)}`, {
        method: "DELETE",
      });
      await ensureAdminPaymentProofsLoaded();
    }
    showToast("Bukti pembayaran dihapus dari server");
    if (typeof refreshRouteData === "function") {
      await refreshRouteData();
    }
  } catch (err) {
    showToast(err.message || "Gagal menghapus bukti pembayaran");
  }
}

async function removeAllAdminPaymentProofs() {
  try {
    if (typeof deleteAllAdminPaymentProofs === "function") {
      await deleteAllAdminPaymentProofs();
    } else {
      await apiFetch("/api/admin/payment-proofs", { method: "DELETE" });
      await ensureAdminPaymentProofsLoaded();
    }
    showToast("Semua bukti pembayaran dihapus dari server");
    if (typeof refreshRouteData === "function") {
      await refreshRouteData();
    }
  } catch (err) {
    showToast(err.message || "Gagal menghapus semua bukti pembayaran");
  }
}