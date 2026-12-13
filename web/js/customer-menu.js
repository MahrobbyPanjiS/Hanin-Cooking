/* Modul ini menangani autentikasi, profil, dan antarmuka pelanggan serta riwayat pesanan karyawan. */

/* ==================== AUTENTIKASI, PROFIL & KLAIM STAMP ==================== */

function inlineJsString(value) {
  const serialized = JSON.stringify(String(value))
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return escapeHtml(serialized);
}

function getIndonesianDateGroupLabel(isoStr) {
  const dateObj = new Date(isoStr);
  if (Number.isNaN(dateObj.getTime())) return "Tanggal Lainnya";

  const now = new Date();
  const toYmd = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const itemYmd = toYmd(dateObj);
  const todayYmd = toYmd(now);

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayYmd = toYmd(yesterday);

  const formattedFull = dateObj.toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  if (itemYmd === todayYmd) return `Hari Ini • ${formattedFull}`;
  if (itemYmd === yesterdayYmd) return `Kemarin • ${formattedFull}`;
  return formattedFull;
}

function groupOrdersByNewestDate(orders) {
  const sorted = [...orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const groups = [];
  const map = new Map();

  sorted.forEach((ord) => {
    const label = getIndonesianDateGroupLabel(ord.created_at);
    if (!map.has(label)) {
      const grp = { label, orders: [] };
      map.set(label, grp);
      groups.push(grp);
    }
    map.get(label).orders.push(ord);
  });

  return groups;
}

/* ==================== RENDERING KOMPONEN UI ==================== */

function isCustomerPushGranted() {
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}

function renderNotifRequirementBanner() {
  if (isCustomerPushGranted()) return "";
  if (!state.store.notif_required && state.realtimeAlertEnabled) return "";

  const isStaff = typeof isInternalStaffOrAdmin === "function" && isInternalStaffOrAdmin();
  const actionFn = isStaff ? "requestBrowserNotification()" : "enableCustomerOrderNotifications()";
  const bannerText = isStaff
    ? "🔔 <strong>Aktifkan Suara & Notif</strong> agar pesanan masuk langsung berbunyi & muncul di layar HP."
    : "🔔 <strong>Aktifkan Suara & Notif</strong> agar status pesanan dimasak & diantar langsung berbunyi di HP.";

  return `
    <div class="notif-banner">
      <span>${bannerText}</span>
      <button type="button" class="notif-banner-btn" onclick="${actionFn}">Aktifkan</button>
    </div>
  `;
}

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

  // Menu habis/tidak tersedia turun ke bawah (murni kondisi item, bukan status toko buka/tutup).
  // Urutan antar menu mengikuti pengaturan admin (sort_order dari API); sort() stabil menjaga urutan itu.
  const isMenuUnavailable = (m) => !m.is_available || m.daily_quota <= 0;
  filteredMenus.sort((a, b) => Number(isMenuUnavailable(a)) - Number(isMenuUnavailable(b)));
  const firstUnavailableIndex = filteredMenus.findIndex(isMenuUnavailable);
  const hasAvailableAbove = firstUnavailableIndex > 0;

  const stampPerItemLabel = Math.max(1, Number(state.store.stamp_value || 1));

  const brandName = typeof getStoreDisplayName === "function" ? getStoreDisplayName() : "Hanin Cooking";
  const brandSubtitle =
    state.store && typeof state.store.store_subtitle === "string"
      ? state.store.store_subtitle.trim()
      : "Nasi Daun Jeruk & Lauk Rumahan";
  const headerLogoUrl =
    state.store && typeof state.store.header_logo_url === "string"
      ? state.store.header_logo_url.trim()
      : "";
  const headerBannerUrl =
    state.store && typeof state.store.header_banner_url === "string"
      ? state.store.header_banner_url.trim()
      : "";

  const headerStyleAttr = headerBannerUrl
    ? `style="background-image: linear-gradient(160deg, rgba(15, 36, 29, 0.85) 0%, rgba(22, 53, 43, 0.90) 100%), url('${escapeHtml(headerBannerUrl)}'); background-size: cover; background-position: center;"`
    : "";

  return `
    ${renderNotifRequirementBanner()}
    <header class="store-header" ${headerStyleAttr}>
      <div class="header-top">
        <div class="brand-wrap">
          <div class="brand-logo" style="${headerLogoUrl ? "padding:0; overflow:hidden;" : ""}">
            ${
              headerLogoUrl
                ? `<img src="${escapeHtml(headerLogoUrl)}" alt="${escapeHtml(brandName)}" style="width:100%; height:100%; object-fit:cover; display:block;" />`
                : `🌿`
            }
          </div>
          <div>
            <h1 class="brand-title">${escapeHtml(brandName)}</h1>
            ${brandSubtitle ? `<p class="brand-subtitle">${escapeHtml(brandSubtitle)}</p>` : ""}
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
          🛵 Antar ke Alamat
        </button>
        <button type="button" class="mode-btn ${state.orderMode === "pickup" ? "active" : ""}" onclick="setOrderMode('pickup')">
          🛍️ Ambil Sendiri
        </button>
      </div>
    </header>

    <div class="category-sticky">
      <input
        type="search"
        id="customerMenuSearchInput"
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
            onclick="setSelectedCategory(${inlineJsString(cat)})"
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
                .map((m, menuIndex) => {
                  const variants = typeof parseMenuVariants === "function" ? parseMenuVariants(m) : [];
                  const hasVariants = variants.length > 0;
                  const menuCartEntries =
                    typeof getCartEntries === "function"
                      ? getCartEntries().filter((entry) => Number(entry.menu && entry.menu.id) === Number(m.id))
                      : state.cart[m.id]
                      ? [state.cart[m.id]]
                      : [];
                  const totalMenuQty = menuCartEntries.reduce((sum, entry) => sum + Number(entry.quantity || 0), 0);
                  const isSelected = totalMenuQty > 0;
                  const inCart = !hasVariants ? state.cart[m.id] || menuCartEntries[0] || null : null;
                  const soldOut = !m.is_available || m.daily_quota <= 0 || !state.store.is_open;
                  const showStampBadge = Boolean(state.store.stamp_enabled && m.earns_stamp !== false);
                  const unavailableDivider =
                    hasAvailableAbove && menuIndex === firstUnavailableIndex
                      ? `<div class="menu-unavailable-divider">Habis / Tidak Tersedia</div>`
                      : "";
                  const variantGroupNames = hasVariants
                    ? variants.map((g) => g.name).join(" • ")
                    : "";

                  return `
                    ${unavailableDivider}
                    <article class="menu-card ${soldOut ? "sold-out" : ""} ${isSelected ? "in-cart" : ""}">
                      <div class="menu-card-leaf-accent" aria-hidden="true">
                        <svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">
                          <!-- Daun Jeruk Utama (Bentuk Angka 8 Bertingkat) -->
                          <path d="M106 14C78 16 56 33 48 56C36 58 23 68 18 85C34 88 47 84 55 74C71 82 95 75 110 51C117 40 117 25 106 14Z" fill="#166534"/>
                          <!-- Daun Jeruk Pendamping -->
                          <path d="M84 68C69 72 58 83 56 97C49 99 42 106 40 116C50 117 58 114 62 107C72 111 86 106 94 91C97 84 93 74 84 68Z" fill="#4D7C0F"/>
                          <!-- Tulang Daun Utama & Cabang -->
                          <path d="M22 83C47 65 75 45 104 16" stroke="#FAF7F0" stroke-width="2.5" stroke-linecap="round"/>
                          <path d="M62 52C71 49 81 49 91 52M74 40C82 37 91 37 99 39M50 62C58 62 65 64 71 68" stroke="#FAF7F0" stroke-width="1.7" stroke-linecap="round"/>
                          <path d="M43 114C57 102 71 89 84 71" stroke="#FAF7F0" stroke-width="1.8" stroke-linecap="round"/>
                        </svg>
                      </div>
                      ${
                        showStampBadge
                          ? `<span class="menu-stamp-badge">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <path d="M20.5 3.5C15.2 3.8 11.1 6.9 9.5 11.2C7.4 11.6 5 13.4 4 16.5C7.1 17.1 9.5 16.3 10.9 14.5C13.8 15.9 18.4 14.7 21.3 10.4C22.5 8.4 22.5 5.5 20.5 3.5Z"/>
                              </svg>
                              <span>+${stampPerItemLabel} Stamp</span>
                            </span>`
                          : ""
                      }
                      <div class="menu-main">
                        <div class="menu-thumb">
                          ${
                            m.image_url
                              ? `<img src="${escapeHtml(m.image_url)}" alt="${escapeHtml(m.name)}" loading="lazy" />`
                              : `<span class="menu-thumb-emoji">${getCategoryEmoji(m.category)}</span><span class="menu-thumb-tag">${escapeHtml(m.category)}</span>`
                          }
                        </div>
                        <div class="menu-info" style="${showStampBadge ? "padding-right: 82px;" : ""}">
                          <h2 class="menu-title">${escapeHtml(m.name)}</h2>
                          <p class="menu-desc">${escapeHtml(m.description)}</p>
                          ${
                            hasVariants
                              ? `<div style="display:inline-flex; align-items:center; gap:5px; font-size:11px; font-weight:700; color:var(--emerald-dark); background:var(--emerald-soft); border:1px solid rgba(22, 101, 52, 0.16); padding:2px 8px; border-radius:999px; margin-bottom:6px; max-width:100%;">
                                  <span>🍽️ Pilih Varian:</span>
                                  <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(variantGroupNames)}</span>
                                </div>`
                              : ""
                          }
                          <div class="menu-bottom-row" style="${showStampBadge ? "margin-right: -82px;" : ""}">
                            <div class="menu-price-wrap">
                              <span class="menu-price">${formatRupiah(m.price)}</span>
                              <span class="menu-quota ${m.daily_quota <= 5 ? "low" : ""}">
                                ${!m.is_available || m.daily_quota <= 0 ? "Habis" : `Sisa ${m.daily_quota} porsi`}
                              </span>
                            </div>

                            ${
                              isSelected
                                ? `
                                  <div class="stepper">
                                    <button type="button" class="stepper-btn" onclick="updateCartQty(${m.id}, -1)">−</button>
                                    <span class="stepper-qty">${totalMenuQty}</span>
                                    <button type="button" class="stepper-btn" onclick="${
                                      hasVariants ? `openVariantModal(${m.id})` : `updateCartQty(${m.id}, 1)`
                                    }">+</button>
                                  </div>
                                `
                                : `
                                  <button type="button" class="btn-add" ${soldOut ? "disabled" : ""} onclick="${
                                    hasVariants ? `openVariantModal(${m.id})` : `updateCartQty(${m.id}, 1)`
                                  }">
                                    ${
                                      !state.store.is_open
                                        ? "Tutup"
                                        : !m.is_available || m.daily_quota <= 0
                                        ? "Habis"
                                        : hasVariants
                                        ? "+ Pilih Varian"
                                        : "+ Tambah"
                                    }
                                  </button>
                                `
                            }
                          </div>
                        </div>
                      </div>

                      ${
                        isSelected && !hasVariants && inCart
                          ? `
                            <div class="item-note-wrap">
                              <span class="item-note-icon" aria-hidden="true">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                              </span>
                              <input
                                type="text"
                                class="item-note-input"
                                placeholder="Catatan item (contoh: sambal pisah, ekstra pedas)..."
                                value="${escapeHtml(inCart.item_notes || "")}"
                                oninput="updateCartNote(${m.id}, this.value)"
                              />
                            </div>
                          `
                          : ""
                      }

                      ${
                        isSelected && hasVariants
                          ? `
                            <div style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border); display:flex; flex-direction:column; gap:6px;">
                              ${menuCartEntries
                                .map((entry) => {
                                  const key = entry.cart_key || String(m.id);
                                  const safeKeyAttr = escapeHtml(key).replace(/'/g, "&#39;");
                                  const entryUnit =
                                    typeof getCartEntryUnitPrice === "function"
                                      ? getCartEntryUnitPrice(entry)
                                      : Number(m.price || 0);
                                  return `
                                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; background:#FAF7F0; border:1px solid var(--border-subtle); border-radius:10px; padding:6px 9px; font-size:12px;">
                                      <div style="min-width:0; flex:1;">
                                        <div style="font-weight:700; color:var(--emerald-dark);">
                                          ${entry.quantity}x ${escapeHtml(entry.variant_summary || "Varian Standar")}
                                        </div>
                                        <div class="mono" style="font-size:11px; color:var(--text-muted);">
                                          ${formatRupiah(entryUnit)} / porsi${
                                            entry.item_notes ? ` • 📝 ${escapeHtml(entry.item_notes)}` : ""
                                          }
                                        </div>
                                      </div>
                                      <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
                                        <button
                                          type="button"
                                          class="btn-secondary"
                                          style="padding:3px 8px; font-size:11px;"
                                          onclick="openVariantModal(${m.id}, '${safeKeyAttr}')"
                                        >
                                          Ubah
                                        </button>
                                        <div class="stepper compact">
                                          <button type="button" class="stepper-btn" onclick="updateCartItemQty('${safeKeyAttr}', -1)">−</button>
                                          <span class="stepper-qty">${entry.quantity}</span>
                                          <button type="button" class="stepper-btn" onclick="updateCartItemQty('${safeKeyAttr}', 1)">+</button>
                                        </div>
                                      </div>
                                    </div>
                                  `;
                                })
                                .join("")}
                              <button
                                type="button"
                                class="btn-secondary"
                                style="width:100%; padding:6px 10px; font-size:11.5px;"
                                onclick="openVariantModal(${m.id})"
                              >
                                + Tambah Varian Lain
                              </button>
                            </div>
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