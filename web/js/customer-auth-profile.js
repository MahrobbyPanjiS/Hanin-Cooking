function resetRegisterDraft() {
  state.registerDraft = {
    name: "",
    phone: "",
    pin: "",
    default_address: "",
  };
}

/* ==================== TAMPIL/SEMBUNYI PIN & SIMPAN LOGIN OTOMATIS ==================== */

function getSavedLogin() {
  const saved = loadJson(STORAGE_KEYS.SAVED_LOGIN, null);
  return saved && saved.phone ? saved : null;
}

function persistSavedLogin(enabled, phone, pin) {
  try {
    if (enabled && phone && pin) {
      saveJson(STORAGE_KEYS.SAVED_LOGIN, { phone: String(phone), pin: String(pin) });
    } else {
      localStorage.removeItem(STORAGE_KEYS.SAVED_LOGIN);
    }
  } catch {
    // Abaikan jika penyimpanan browser dibatasi (mode privat, dll).
  }
  state.loginRemember = Boolean(enabled && phone && pin);
}

window.setLoginRemember = (checked) => {
  state.loginRemember = Boolean(checked);
  if (!checked) {
    // Dinonaktifkan: hapus akun tersimpan saat itu juga.
    try {
      localStorage.removeItem(STORAGE_KEYS.SAVED_LOGIN);
    } catch {
      // Abaikan.
    }
  }
};

window.setRegisterRemember = (checked) => {
  state.registerRemember = Boolean(checked);
};

function pinEyeIcon(visible) {
  return visible
    ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`
    : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
}

window.togglePinVisibility = (kind) => {
  if (!state.showPin) state.showPin = { login: false, register: false };
  state.showPin[kind] = !state.showPin[kind];
  const visible = state.showPin[kind];
  // Ubah langsung di DOM (tanpa render ulang) supaya isian dan kursor tidak terganggu.
  const input = document.getElementById(`${kind}PinInput`);
  const btn = document.getElementById(`${kind}PinToggle`);
  if (input) input.type = visible ? "text" : "password";
  if (btn) {
    btn.innerHTML = pinEyeIcon(visible);
    btn.setAttribute("aria-label", visible ? "Sembunyikan PIN" : "Tampilkan PIN");
    btn.setAttribute("aria-pressed", visible ? "true" : "false");
  }
};

function renderPinInput(kind, value, placeholder, draftKey) {
  const visible = Boolean(state.showPin && state.showPin[kind]);
  const draftName = kind === "login" ? "loginDraft" : "registerDraft";
  const sync = `state.${draftName}.${draftKey} = this.value`;
  return `
    <div style="position:relative;">
      <input
        id="${kind}PinInput"
        type="${visible ? "text" : "password"}"
        name="pin"
        inputmode="numeric"
        maxlength="6"
        class="form-input"
        style="padding-right:46px;"
        placeholder="${placeholder}"
        autocomplete="${kind === "login" ? "current-password" : "new-password"}"
        value="${escapeHtml(value)}"
        oninput="${sync}"
        onchange="${sync}"
        required
      />
      <button
        type="button"
        id="${kind}PinToggle"
        onmousedown="event.preventDefault()"
        onclick="togglePinVisibility('${kind}')"
        aria-label="${visible ? "Sembunyikan PIN" : "Tampilkan PIN"}"
        aria-pressed="${visible ? "true" : "false"}"
        style="position:absolute; right:6px; top:50%; transform:translateY(-50%); width:38px; height:38px; display:flex; align-items:center; justify-content:center; background:none; border:none; padding:0; color:var(--text-muted); cursor:pointer;"
      >${pinEyeIcon(visible)}</button>
    </div>
  `;
}

function renderRememberCheckbox(kind) {
  const isLogin = kind === "login";
  const checked = isLogin ? state.loginRemember : state.registerRemember;
  const handler = isLogin ? "setLoginRemember(this.checked)" : "setRegisterRemember(this.checked)";
  const label = isLogin
    ? "Ingat akun di perangkat ini (nomor &amp; PIN terisi otomatis)"
    : "Simpan otomatis untuk login berikutnya";
  return `
    <label style="display:flex; align-items:flex-start; gap:8px; font-size:12.5px; margin:2px 0 14px; cursor:pointer;">
      <input type="checkbox" name="remember" ${checked ? "checked" : ""} onchange="${handler}" style="margin-top:2px; flex-shrink:0;" />
      <span>
        ${label}
        <br /><small style="color:var(--text-muted);">PIN disimpan di perangkat ini saja. Jangan aktifkan di HP/komputer bersama.</small>
      </span>
    </label>
  `;
}

function resetLoginDraft() {
  state.loginDraft = {
    phone: "",
    pin: "",
  };
}

async function handleAuthSubmit(event, mode) {
  event.preventDefault();
  const form = event.target;
  try {
    if (mode === "register") {
      const payload = {
        name: form.name.value,
        phone: form.phone.value,
        pin: form.pin.value,
        default_address: form.default_address.value,
      };
      const rememberChecked = form.remember ? form.remember.checked : false;
      const user = await apiFetch("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      persistSavedLogin(rememberChecked, payload.phone, payload.pin);
      resetRegisterDraft();
      state.user = user;
      saveJson(STORAGE_KEYS.USER, user);
      if (user.default_address) {
        state.checkoutAddress = user.default_address;
        try {
          localStorage.setItem(STORAGE_KEYS.SAVED_DELIVERY_ADDRESS, user.default_address);
        } catch {
          // Abaikan jika penyimpanan browser dibatasi.
        }
      }
      showToast(`Selamat bergabung, ${user.name}!`);
    } else {
      const loginPhone = form.phone.value;
      const loginPin = form.pin.value;
      const rememberChecked = form.remember ? form.remember.checked : false;
      const user = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          phone: loginPhone,
          pin: loginPin,
        }),
      });
      persistSavedLogin(rememberChecked, loginPhone, loginPin);
      resetLoginDraft();
      state.user = user;
      saveJson(STORAGE_KEYS.USER, user);
      if (user.default_address) {
        state.checkoutAddress = user.default_address;
        try {
          localStorage.setItem(STORAGE_KEYS.SAVED_DELIVERY_ADDRESS, user.default_address);
        } catch {
          // Abaikan jika penyimpanan browser dibatasi.
        }
      }
      showToast(`Halo kembali, ${user.name}!`);
    }
    await refreshRouteData();
    if (typeof startOrderRealtimeListener === "function") {
      startOrderRealtimeListener();
    }
    if (
      state.user &&
      ["staff", "admin"].includes(state.user.role) &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      try {
        await subscribeStaffPushNotifications();
      } catch (pushError) {
        console.error("Login berhasil, tetapi Web Push belum tersambung:", pushError);
        showToast(`Suara real-time aktif (Web Push latar belum siap: ${pushError.message})`);
      }
    } else if (
      state.user &&
      state.user.role === "customer" &&
      typeof enableCustomerOrderNotifications === "function"
    ) {
      enableCustomerOrderNotifications([], { silent: true }).catch((err) => {
        console.warn("Langganan push pelanggan belum tersambung:", err);
      });
    }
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
    state.user = { ...updated, session_token: state.user.session_token };
    saveJson(STORAGE_KEYS.USER, state.user);
    if (updated.default_address) {
      state.checkoutAddress = updated.default_address;
      try {
        localStorage.setItem(STORAGE_KEYS.SAVED_DELIVERY_ADDRESS, updated.default_address);
      } catch {
        // Abaikan jika penyimpanan browser dibatasi.
      }
    }
    const savedLogin = getSavedLogin();
    const changedPin = form.new_pin.value;
    if (savedLogin && changedPin) {
      persistSavedLogin(true, savedLogin.phone, changedPin);
    }
    form.new_pin.value = "";
    state.profileAccountEditing = false;
    showToast("Profil dan alamat default tersimpan!");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleClaimStampVoucher() {
  if (!state.user || !state.user.id || state.isClaimingStamp) return;
  state.isClaimingStamp = true;
  render();
  try {
    const res = await apiFetch(`/api/users/${encodeURIComponent(state.user.id)}/claim-stamp`, {
      method: "POST",
    });
    if (res.user) {
      state.user = { ...res.user, session_token: state.user.session_token };
      saveJson(STORAGE_KEYS.USER, state.user);
    }
    if (typeof fetchAvailableVouchersForCurrentUser === "function") {
      try {
        state.autoVouchers = await fetchAvailableVouchersForCurrentUser();
      } catch {
        // Abaikan jika gagal memuat ulang voucher
      }
    }
    const code = res.voucher && res.voucher.code ? res.voucher.code : "";
    showToast(
      code
        ? `🎉 Voucher ${code} berhasil diklaim! Bisa langsung diceklis saat checkout.`
        : res.message || "Voucher stamp berhasil diklaim!"
    );
  } catch (err) {
    showToast(err.message);
  } finally {
    state.isClaimingStamp = false;
    render();
  }
}

async function handleLogout() {
  if (state.user && state.user.session_token) {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch (err) {
      console.error("Sesi server tidak berhasil diakhiri:", err);
    }
  }
  state.profileAccountEditing = false;
  state.user = null;
  const savedLogin = getSavedLogin();
  state.authTab = "login";
  state.loginDraft = {
    phone: savedLogin ? savedLogin.phone : "",
    pin: savedLogin ? savedLogin.pin : "",
  };
  state.loginRemember = Boolean(savedLogin);
  localStorage.removeItem(STORAGE_KEYS.USER);
  state.orders = [];
  state.selectedVoucherCodes = [];
  state.appliedVoucher = null;
  showToast("Berhasil keluar dari akun");
  refreshRouteData();
}

/* ==================== HELPER PENGELOMPOKAN TANGGAL ==================== */

function getActivePromoBanners() {
  const raw = Array.isArray(state.store.promo_banners) ? state.store.promo_banners : [];
  return raw.filter((b) => b && typeof b.image_url === "string" && b.image_url.trim() && b.is_active !== false);
}

function getPromoTagMeta(tagRaw) {
  const tag = (tagRaw || "Promo").trim();
  const lower = tag.toLowerCase();
  if (lower === "event") return { emoji: "🎉", cls: "tag-event", label: tag };
  if (lower === "menu baru") return { emoji: "🍛", cls: "tag-menu-baru", label: tag };
  if (lower === "info") return { emoji: "📢", cls: "tag-info", label: tag };
  return { emoji: "🔥", cls: "tag-promo", label: tag || "Promo" };
}

function renderPromoBannerCarousel() {
  const banners = getActivePromoBanners();
  if (banners.length === 0) return "";

  const rawIdx = Number(window.__promoSlideIndex || 0);
  const currentIdx = ((rawIdx % banners.length) + banners.length) % banners.length;
  window.__promoSlideIndex = currentIdx;

  return `
    <section class="promo-carousel-card" aria-label="Banner Promo dan Event">
      <div class="promo-carousel-header">
        <span>✨ Promo & Event Spesial</span>
        ${
          banners.length > 1
            ? `<span id="promoSlideCounter" class="mono" style="font-size:11.5px; color:var(--text-muted);">${currentIdx + 1}/${banners.length}</span>`
            : ""
        }
      </div>

      <div class="promo-carousel-viewport">
        <div
          id="promoCarouselTrack"
          class="promo-carousel-track"
          onscroll="handlePromoCarouselScroll(this)"
          ontouchstart="window.__promoUserInteractedAt = Date.now()"
          onpointerdown="window.__promoUserInteractedAt = Date.now()"
        >
          ${banners
            .map((b, idx) => {
              const meta = getPromoTagMeta(b.tag);
              const titleText = (b.title || "").trim();
              return `
                <div class="promo-slide">
                  <img
                    src="${escapeHtml(b.image_url)}"
                    alt="${escapeHtml(titleText || `${meta.label} #${idx + 1}`)}"
                    loading="${idx === 0 ? "eager" : "lazy"}"
                  />
                  <span class="promo-slide-badge ${meta.cls}">${meta.emoji} ${escapeHtml(meta.label)}</span>
                  ${titleText ? `<div class="promo-slide-caption">${escapeHtml(titleText)}</div>` : ""}
                </div>
              `;
            })
            .join("")}
        </div>

        ${
          banners.length > 1
            ? `
              <button type="button" class="promo-nav-btn prev" onclick="stepPromoSlide(-1)" aria-label="Slide sebelumnya">‹</button>
              <button type="button" class="promo-nav-btn next" onclick="stepPromoSlide(1)" aria-label="Slide berikutnya">›</button>
            `
            : ""
        }
      </div>

      ${
        banners.length > 1
          ? `
            <div id="promoCarouselDots" class="promo-carousel-dots">
              ${banners
                .map(
                  (_, idx) => `
                  <button
                    type="button"
                    class="promo-dot ${idx === currentIdx ? "active" : ""}"
                    onclick="goToPromoSlide(${idx})"
                    aria-label="Ke slide ${idx + 1}"
                  ></button>
                `
                )
                .join("")}
            </div>
          `
          : ""
      }
    </section>
  `;
}

function renderCustomerProfile() {
  const target = Math.max(1, state.store.stamp_target || 10);
  const rewardVal = Number(state.store.stamp_reward_value ?? 13000);
  const stickerUrl = (state.store.stamp_sticker_url || "").trim();
  const brandName = typeof getStoreDisplayName === "function" ? getStoreDisplayName() : "Hanin Cooking";

  if (!state.user) {
    const draft = state.registerDraft || { name: "", phone: "", pin: "", default_address: "" };
    const loginDraft = state.loginDraft || { phone: "", pin: "" };
    return `
      ${renderNotifRequirementBanner()}
      <header class="store-header" style="padding-bottom: 16px;">
        <h1 class="brand-title">Akun ${escapeHtml(brandName)}</h1>
        <p class="brand-subtitle">Simpan alamat antar, riwayat permanen & kumpulkan stamp</p>
      </header>

      <main class="section-wrap">
        ${renderPromoBannerCarousel()}

        <div class="card-box" style="background: var(--emerald-soft); border-color: rgba(15,36,29,0.15);">
          <div style="font-weight: 800; color: var(--emerald-dark); margin-bottom: 4px;">🎁 Keuntungan Member Gratis</div>
          <div style="font-size: 12.5px; color: var(--text-main);">
• Checkout cepat tanpa ketik ulang nama & alamat Blok/Nomor<br/>
• Riwayat pesanan aman tersimpan walau ganti HP<br/>
• Kumpulkan <strong>${target} Stamp</strong> untuk diklaim jadi voucher <strong>${formatRupiah(rewardVal)}</strong> (<em>${escapeHtml(state.store.stamp_reward_text)}</em>)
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
                    <input
                      type="tel"
                      name="phone"
                      class="form-input"
                      placeholder="08xxxxxxxxxx"
                      value="${escapeHtml(loginDraft.phone)}"
                      oninput="state.loginDraft.phone = this.value"
                      onchange="state.loginDraft.phone = this.value"
                      required
                    />
                  </div>
                  <div class="form-group">
                    <label class="form-label">PIN (4 - 6 digit)</label>
                    ${renderPinInput("login", loginDraft.pin, "••••••", "pin")}
                  </div>
                  ${renderRememberCheckbox("login")}
                  <button type="submit" class="btn-primary">Masuk ke Akun</button>
                </form>
              `
              : `
                <form onsubmit="handleAuthSubmit(event, 'register')">
                  <div class="form-group">
                    <label class="form-label">Nama Panggilan</label>
                    <input
                      type="text"
                      name="name"
                      class="form-input"
                      placeholder="Contoh: Roppan / Budi"
                      value="${escapeHtml(draft.name)}"
                      oninput="state.registerDraft.name = this.value"
                      onchange="state.registerDraft.name = this.value"
                      required
                    />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Nomor WhatsApp / HP</label>
                    <input
                      type="tel"
                      name="phone"
                      class="form-input"
                      placeholder="08xxxxxxxxxx"
                      value="${escapeHtml(draft.phone)}"
                      oninput="state.registerDraft.phone = this.value"
                      onchange="state.registerDraft.phone = this.value"
                      required
                    />
                  </div>
                  <div class="form-group">
                    <label class="form-label">Buat PIN (4 - 6 digit angka)</label>
                    ${renderPinInput("register", draft.pin, "Contoh: 123456", "pin")}
                  </div>
                  <div class="form-group">
                    <label class="form-label">Alamat Langganan (Opsional)</label>
                    <input
                      type="text"
                      name="default_address"
                      class="form-input"
                      placeholder="Contoh: Blok G12 No 13"
                      value="${escapeHtml(draft.default_address)}"
                      oninput="state.registerDraft.default_address = this.value"
                      onchange="state.registerDraft.default_address = this.value"
                    />
                  </div>
                  ${renderRememberCheckbox("register")}
                  <button type="submit" class="btn-primary">Daftar Sekarang</button>
                </form>
              `
          }
        </div>
      </main>
    `;
  }

  const canClaim = state.user.stamps >= target;
  const stampProgress = canClaim ? target : state.user.stamps % target;
  const claimableCount = Math.floor(state.user.stamps / target);
  const myStampVouchers = (Array.isArray(state.autoVouchers) ? state.autoVouchers : []).filter(
    (v) => v && v.is_active && v.owner_user_id && v.owner_user_id === state.user.id
  );
  const roleLabel =
    state.user.role === "admin"
      ? "Admin Owner"
      : state.user.role === "staff"
      ? "Karyawan Dapur"
      : "Member";

  return `
    ${renderNotifRequirementBanner()}
    <header class="store-header" style="padding-bottom: 16px;">
      <div class="header-top">
        <div>
          <h1 class="brand-title">Profil ${roleLabel}</h1>
          <p class="brand-subtitle">${escapeHtml(state.user.phone)}</p>
        </div>
        <button type="button" class="btn-secondary" style="padding: 6px 12px;" onclick="handleLogout()">
          Keluar
        </button>
      </div>
    </header>

    <main class="section-wrap">
      ${renderPromoBannerCarousel()}

      ${
        state.store.stamp_enabled
          ? `
            <section class="member-card" aria-label="Kartu Stamp Loyalty">
              <div class="member-card-header">
                <div style="min-width:0;">
                  <div class="member-card-eyebrow">
                    <span class="member-eyebrow-dot" aria-hidden="true"></span>
                    <span>${escapeHtml(brandName.toUpperCase())} LOYALTY CARD</span>
                  </div>
                  <div class="member-card-name">${escapeHtml(state.user.name)}</div>
                </div>
                <div class="member-stamp-counter">
                  <div class="member-stamp-count-row">
                    <span class="member-stamp-number">${state.user.stamps}</span>
                    <span class="member-stamp-unit">Stamp</span>
                  </div>
                  <div class="member-claim-status-pill ${claimableCount > 0 ? "ready" : ""}">
                    ${
                      claimableCount > 0
                        ? `${claimableCount}x Siap Diklaim`
                        : `${stampProgress}/${target} Terkumpul`
                    }
                  </div>
                </div>
              </div>

              <div class="stamp-grid">
                ${Array.from({ length: target })
                  .map((_, idx) => {
                    const filled = idx < stampProgress;
                    const inner = filled
                      ? stickerUrl
                        ? `<img src="${escapeHtml(stickerUrl)}" alt="Stiker Stamp" style="width:78%; height:78%; object-fit:contain; display:block;" />`
                        : `<span class="stamp-fallback-mark">🌿</span>`
                      : `${String(idx + 1).padStart(2, "0")}`;
                    return `<div class="stamp-slot ${filled ? "filled" : ""}" style="--stamp-idx:${idx};">${inner}</div>`;
                  })
                  .join("")}
              </div>

              <div class="member-reward-strip">
                <span class="member-reward-icon" aria-hidden="true">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 12 20 22 4 22 4 12"></polyline>
                    <rect x="2" y="7" width="20" height="5"></rect>
                    <line x1="12" y1="22" x2="12" y2="7"></line>
                    <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path>
                    <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path>
                  </svg>
                </span>
                <span>
                  Setiap <strong>${target} Stamp</strong> = Voucher potongan <strong>${formatRupiah(rewardVal)}</strong> (<em>${escapeHtml(state.store.stamp_reward_text)}</em>)
                </span>
              </div>

              <button
                type="button"
                class="member-claim-btn ${canClaim && !state.isClaimingStamp ? "is-ready" : "is-locked"}"
                ${canClaim && !state.isClaimingStamp ? "" : "disabled"}
                onclick="handleClaimStampVoucher()"
              >
                ${
                  state.isClaimingStamp
                    ? `<span>Memproses Klaim...</span>`
                    : canClaim
                    ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"></path>
                        <rect x="2" y="7" width="20" height="5" rx="1"></rect>
                        <line x1="12" y1="22" x2="12" y2="7"></line>
                        <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path>
                        <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path>
                      </svg>
                      <span>Klaim ${target} Stamp Jadi Voucher (${formatRupiah(rewardVal)})</span>`
                    : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                        <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                      </svg>
                      <span>Klaim Voucher (butuh ${target - state.user.stamps} stamp lagi)</span>`
                }
              </button>

              <div class="member-stub-divider" aria-hidden="true">
                <div class="member-stub-line"></div>
              </div>

              <div>
                <div class="member-voucher-header">
                  <div class="member-voucher-title">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"></path>
                      <path d="M13 5v2"></path>
                      <path d="M13 17v2"></path>
                      <path d="M13 11v2"></path>
                    </svg>
                    <span>Voucher Klaim Stamp Milikmu</span>
                  </div>
                  <span class="member-voucher-count-badge">${myStampVouchers.length}</span>
                </div>
                ${
                  myStampVouchers.length > 0
                    ? `${myStampVouchers
                        .map(
                          (mv) => `<div class="member-voucher-item">
                            <span class="mono" style="font-weight:800; color:#FFD77A;">${escapeHtml(mv.code)}</span>
                            <span class="mono" style="color:#FFFDF9; font-weight:700;">Potongan ${formatRupiah(mv.discount_value)}</span>
                          </div>`
                        )
                        .join("")}
                      <div style="font-size:11px; color:rgba(255,253,249,0.74); margin-top:5px;">
                        Voucher tersimpan sampai dipakai. Saat checkout, centang di daftar voucher (bisa dipakai bersamaan).
                      </div>`
                    : `<div class="member-voucher-empty">Belum ada voucher. Voucher hasil klaim akan tersimpan di sini dan bisa dikumpulkan.</div>`
                }
              </div>
            </section>
          `
          : ""
      }

      ${renderProfileAccountCard()}

      ${renderCustomerSoundSettingsCard()}
    </main>
  `;
}

/* ==================== PROFIL RINGKAS & PENGATURAN SUARA PELANGGAN ==================== */

function renderProfileAccountCard() {
  const u = state.user;
  if (!u) return "";

  if (!state.profileAccountEditing) {
    return `
      <div class="card-box">
        <div class="section-heading">
          <span>Akun & Alamat Default</span>
          <button type="button" class="btn-secondary" style="padding:5px 12px;" onclick="setProfileAccountEditing(true)">✏️ Edit</button>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px; font-size:13px;">
          <div style="display:flex; justify-content:space-between; gap:12px;">
            <span style="color:var(--text-muted);">Nama</span>
            <strong style="text-align:right;">${escapeHtml(u.name)}</strong>
          </div>
          <div style="display:flex; justify-content:space-between; gap:12px;">
            <span style="color:var(--text-muted);">Alamat default</span>
            <strong style="text-align:right;">${escapeHtml(u.default_address || "Belum diatur")}</strong>
          </div>
          <div style="display:flex; justify-content:space-between; gap:12px;">
            <span style="color:var(--text-muted);">PIN</span>
            <strong class="mono">••••••</strong>
          </div>
        </div>
      </div>
    `;
  }

  return `
    <div class="card-box">
      <div class="section-heading">Edit Akun & Alamat Default</div>
      <form onsubmit="handleProfileUpdate(event)">
        <div class="form-group">
          <label class="form-label">Nama Lengkap / Panggilan</label>
          <input type="text" name="name" class="form-input" value="${escapeHtml(u.name)}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Alamat Default (Otomatis terisi saat checkout)</label>
          <input type="text" name="default_address" class="form-input" value="${escapeHtml(u.default_address || "")}" placeholder="Contoh: Blok G12 No 13" />
        </div>
        <div class="form-group">
          <label class="form-label">Ganti PIN Baru (Kosongkan jika tidak ingin mengubah)</label>
          <input type="password" name="new_pin" inputmode="numeric" maxlength="6" class="form-input" placeholder="PIN baru 4-6 digit" />
        </div>
        <div style="display:flex; gap:8px;">
          <button type="submit" class="btn-primary">Simpan Perubahan</button>
          <button type="button" class="btn-secondary" style="white-space:nowrap;" onclick="setProfileAccountEditing(false)">Batal</button>
        </div>
      </form>
    </div>
  `;
}

function renderCustomerSoundSettingsCard() {
  const chosen = String(state.customerNotifSound || "");
  const storeSound = String(
    (state.store && state.store.customer_notif_sound) || "bell"
  );
  const volumePct = Math.round(clampNotifVolume(state.customerNotifVolume) * 100);
  const opt = (value, label) =>
    `<option value="${escapeHtml(value)}" ${chosen === value ? "selected" : ""}>${label}</option>`;

  return `
    <div class="card-box">
      <div class="section-heading">🔔 Suara Notifikasi Pesanan</div>
      <p style="font-size:12px; color:var(--text-muted); margin:-2px 0 10px;">
        Dipakai saat pesananmu dimasak, diantar, atau selesai. Pengaturan ini tersimpan di perangkat ini saja.
      </p>

      <div class="form-group">
        <label class="form-label">Nada Suara</label>
        <div style="display:flex; gap:8px;">
          <select class="form-select" onchange="handleCustomerSoundChange(this.value)">
            ${opt("", `Ikuti default toko (${escapeHtml(getSoundLabel(storeSound))})`)}
            ${opt("chime", "🎵 Chime Lembut")}
            ${opt("bell", "🛎️ Bel Kasir Ting-Tong")}
            ${opt("alarm", "🚨 Alarm Tegas")}
          </select>
          <button type="button" class="btn-secondary" style="white-space:nowrap;" onclick="testCustomerSound()">▶ Tes</button>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" style="display:flex; justify-content:space-between;">
          <span>Volume Suara</span>
          <span id="customerVolumeLabel" class="mono">${volumePct}%</span>
        </label>
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          value="${volumePct}"
          style="width:100%; accent-color:var(--emerald-dark);"
          oninput="handleCustomerVolumeInput(this.value)"
          onchange="testCustomerSound()"
        />
      </div>

      <div style="background:#FAF7F0; border:1px solid var(--border-subtle); border-radius:12px; padding:10px 12px; font-size:12px;">
        <div style="display:flex; justify-content:space-between; gap:8px; align-items:center; flex-wrap:wrap;">
          <span>Izin notifikasi: <strong>${escapeHtml(getNotificationPermissionLabel())}</strong></span>
          <button type="button" class="btn-secondary" style="padding:5px 10px;" onclick="openAppNotificationSettings()">⚙️ Buka Pengaturan Notifikasi</button>
        </div>
        <div style="color:var(--text-muted); margin-top:6px;">
          Volume di sini mengatur suara saat halaman terbuka. Suara notifikasi saat layar terkunci mengikuti pengaturan HP.
        </div>
      </div>
    </div>
  `;
}

window.setProfileAccountEditing = (editing) => {
  state.profileAccountEditing = Boolean(editing);
  render();
};

window.handleCustomerSoundChange = (value) => {
  setCustomerNotificationSound(value);
  playCustomerProcessingSound();
};

window.handleCustomerVolumeInput = (value) => {
  setCustomerNotificationVolume(Number(value) / 100, false);
  const label = document.getElementById("customerVolumeLabel");
  if (label) label.textContent = `${Math.round(Number(value))}%`;
};

window.testCustomerSound = () => {
  playCustomerProcessingSound();
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(120);
  }
};

