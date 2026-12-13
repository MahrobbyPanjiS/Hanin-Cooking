async function replaceDraftAssetUrl(oldUrl, newUrl) {
  const prev = typeof oldUrl === "string" ? oldUrl.trim() : "";
  const next = typeof newUrl === "string" ? newUrl.trim() : "";
  if (
    prev &&
    prev !== next &&
    Array.isArray(state.pendingUploadedAssets) &&
    state.pendingUploadedAssets.includes(prev) &&
    typeof deleteUploadedAssetOnServer === "function"
  ) {
    await deleteUploadedAssetOnServer(prev);
  }
}

function getStoreDraftValue(draftKey, storeKey, fallback = "") {
  if (state[draftKey] !== null && state[draftKey] !== undefined) {
    return state[draftKey];
  }
  const storeVal = state.store && state.store[storeKey] !== undefined ? state.store[storeKey] : fallback;
  state[draftKey] = storeVal;
  return storeVal;
}

function setStoreDraftValue(draftKey, value, shouldRender = false) {
  state[draftKey] = value;
  if (shouldRender) {
    render();
  }
}

async function clearStoreAssetDraft(draftKey, storeKey) {
  const currentVal = getStoreDraftValue(draftKey, storeKey, "");
  await replaceDraftAssetUrl(currentVal, "");
  state[draftKey] = "";
  render();
}

async function handleHeaderLogoFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Harap pilih file gambar logo (PNG/JPG/WEBP)");
    return;
  }
  try {
    const prevDraft = getStoreDraftValue("headerLogoUrlDraft", "header_logo_url", "");
    const uploadedUrl = await uploadFileToServer(file, true, true, 512);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.headerLogoUrlDraft = uploadedUrl;
    showToast("Logo header toko berhasil diunggah! Klik Simpan Semua Pengaturan Sistem.");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleHeaderBannerFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Harap pilih file gambar banner (JPG/PNG/WEBP)");
    return;
  }
  try {
    const prevDraft = getStoreDraftValue("headerBannerUrlDraft", "header_banner_url", "");
    const uploadedUrl = await uploadFileToServer(file, true, false, 1400);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.headerBannerUrlDraft = uploadedUrl;
    showToast("Banner header toko berhasil diunggah! Klik Simpan Semua Pengaturan Sistem.");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleAppIconFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Harap pilih file gambar ikon aplikasi (PNG/JPG/WEBP)");
    return;
  }
  try {
    const prevDraft = getStoreDraftValue("appIconUrlDraft", "app_icon_url", "");
    const uploadedUrl = await uploadFileToServer(file, true, true, 512);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.appIconUrlDraft = uploadedUrl;
    showToast("Ikon aplikasi & favicon berhasil diunggah! Klik Simpan Semua Pengaturan Sistem.");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleNotifIconFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Harap pilih file gambar ikon notifikasi (PNG/JPG/WEBP)");
    return;
  }
  try {
    const prevDraft = getStoreDraftValue("notifIconUrlDraft", "notif_icon_url", "");
    const uploadedUrl = await uploadFileToServer(file, true, true, 256);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.notifIconUrlDraft = uploadedUrl;
    showToast("Ikon notifikasi berhasil diunggah! Klik Simpan Semua Pengaturan Sistem.");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleOgImageFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Harap pilih file gambar preview link (JPG/PNG/WEBP)");
    return;
  }
  try {
    const prevDraft = getStoreDraftValue("ogImageUrlDraft", "og_image_url", "");
    const uploadedUrl = await uploadFileToServer(file, true, false, 1200);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.ogImageUrlDraft = uploadedUrl;
    showToast("Gambar preview link URL berhasil diunggah! Klik Simpan Semua Pengaturan Sistem.");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleQrisFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Harap pilih file gambar QRIS (JPG/PNG)");
    return;
  }
  try {
    const prevDraft = state.qrisUrlDraft;
    const uploadedUrl = await uploadFileToServer(file, true, false, 900);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.qrisUrlDraft = uploadedUrl;
    showToast("Gambar QRIS berhasil diunggah! Klik Simpan Semua Pengaturan Sistem.");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleClearQrisDraft() {
  await replaceDraftAssetUrl(state.qrisUrlDraft, "");
  state.qrisUrlDraft = "";
  render();
}

async function handleStampStickerFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Harap pilih file gambar stiker (PNG/JPG/WEBP)");
    return;
  }
  try {
    const prevDraft = state.stampStickerUrlDraft;
    const uploadedUrl = await uploadFileToServer(file, true, true, 512);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.stampStickerUrlDraft = uploadedUrl;
    showToast("Gambar stiker stamp berhasil diunggah! Klik Simpan Semua Pengaturan Sistem.");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleClearStampStickerDraft() {
  await replaceDraftAssetUrl(state.stampStickerUrlDraft, "");
  state.stampStickerUrlDraft = "";
  state.store.stamp_sticker_url = "";
  render();
}

function getPromoBannersDraft() {
  if (!Array.isArray(state.promoBannersDraft)) {
    state.promoBannersDraft = JSON.parse(JSON.stringify(state.store.promo_banners || []));
  }
  return state.promoBannersDraft;
}

function getPromoSlideIntervalSecDraft() {
  if (typeof state.promoSlideIntervalDraftSec === "number" && !Number.isNaN(state.promoSlideIntervalDraftSec)) {
    return state.promoSlideIntervalDraftSec;
  }
  const rawMs = typeof state.store.promo_slide_interval_ms === "number" ? state.store.promo_slide_interval_ms : 4500;
  state.promoSlideIntervalDraftSec = rawMs <= 0 ? 0 : Math.round((rawMs / 1000) * 10) / 10;
  return state.promoSlideIntervalDraftSec;
}

function setPromoSlideIntervalSecDraft(secValue, shouldRender = true) {
  const num = Number(secValue);
  if (Number.isNaN(num) || num <= 0) {
    state.promoSlideIntervalDraftSec = 0;
  } else {
    state.promoSlideIntervalDraftSec = Math.min(60, Math.max(1, Math.round(num * 10) / 10));
  }
  if (shouldRender) {
    render();
  }
}

async function handlePromoBannerFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Harap pilih file gambar banner (JPG/PNG/WEBP)");
    return;
  }
  try {
    const uploadedUrl = await uploadFileToServer(file, true, false, 1200);
    const list = getPromoBannersDraft();
    list.push({
      id: `banner_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      image_url: uploadedUrl,
      tag: "Promo",
      title: "",
      is_active: true,
    });
    showToast("Banner slide berhasil diunggah! Klik Simpan Semua Pengaturan Sistem.");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

function updatePromoBannerField(index, field, value) {
  const list = getPromoBannersDraft();
  if (!list[index]) return;
  list[index][field] = value;
}

function movePromoBanner(index, direction) {
  const list = getPromoBannersDraft();
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= list.length) return;
  const temp = list[index];
  list[index] = list[targetIndex];
  list[targetIndex] = temp;
  render();
}

async function removePromoBanner(index) {
  const list = getPromoBannersDraft();
  if (!list[index]) return;
  if (!confirm(`Hapus banner slide #${index + 1} ini?`)) return;
  const [removed] = list.splice(index, 1);
  if (removed && removed.image_url) {
    await replaceDraftAssetUrl(removed.image_url, "");
  }
  render();
}

async function handleNotifAudioSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("audio/")) {
    showToast("Harap pilih file audio (MP3/WAV/OGG)");
    return;
  }
  try {
    const prevDraft = state.notifSoundDraft;
    const uploadedUrl = await uploadFileToServer(file, false, false);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.notifSoundDraft = uploadedUrl;
    playOrderSound(uploadedUrl);
    showToast("Suara notifikasi kustom berhasil diunggah!");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleCustomerNotifAudioSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("audio/")) {
    showToast("Harap pilih file audio (MP3/WAV/OGG)");
    return;
  }
  try {
    const prevDraft = state.customerNotifSoundDraft;
    const uploadedUrl = await uploadFileToServer(file, false, false);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.customerNotifSoundDraft = uploadedUrl;
    playOrderSound(uploadedUrl);
    showToast("Suara notifikasi pelanggan berhasil diunggah! Klik Simpan Semua Pengaturan Sistem.");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleStoreUpdate(event) {
  event.preventDefault();
  const form = event.target;
  const intervalSec = getPromoSlideIntervalSecDraft();
  const intervalMs = intervalSec <= 0 ? 0 : Math.round(intervalSec * 1000);

  const storeNameVal = String(getStoreDraftValue("storeNameDraft", "store_name", "Hanin Cooking")).trim() || "Hanin Cooking";
  const storeSubtitleVal = String(getStoreDraftValue("storeSubtitleDraft", "store_subtitle", "Nasi Daun Jeruk & Lauk Rumahan")).trim();
  const headerLogoVal = String(getStoreDraftValue("headerLogoUrlDraft", "header_logo_url", "")).trim();
  const headerBannerVal = String(getStoreDraftValue("headerBannerUrlDraft", "header_banner_url", "")).trim();
  const notifIconVal = String(getStoreDraftValue("notifIconUrlDraft", "notif_icon_url", "")).trim();
  const appIconVal = String(getStoreDraftValue("appIconUrlDraft", "app_icon_url", "")).trim();
  const siteUrlVal = String(getStoreDraftValue("siteUrlDraft", "site_url", "")).trim().replace(/\/+$/, "");
  const ogTitleVal = String(getStoreDraftValue("ogTitleDraft", "og_title", "")).trim();
  const ogDescVal = String(getStoreDraftValue("ogDescriptionDraft", "og_description", "")).trim();
  const ogImgVal = String(getStoreDraftValue("ogImageUrlDraft", "og_image_url", "")).trim();
  const bannersList = getPromoBannersDraft();

  try {
    await apiFetch("/api/admin/store", {
      method: "PUT",
      body: JSON.stringify({
        is_open: form.is_open.checked,
        announcement: form.announcement.value,
        store_name: storeNameVal,
        store_subtitle: storeSubtitleVal,
        header_logo_url: headerLogoVal,
        header_banner_url: headerBannerVal,
        notif_icon_url: notifIconVal,
        app_icon_url: appIconVal,
        site_url: siteUrlVal,
        og_title: ogTitleVal,
        og_description: ogDescVal,
        og_image_url: ogImgVal,
        qris_image_url: state.qrisUrlDraft,
        notif_sound: state.notifSoundDraft,
        customer_notif_sound: state.customerNotifSoundDraft || state.store.customer_notif_sound || "bell",
        notif_required: form.notif_required.checked,
        stamp_enabled: form.stamp_enabled.checked,
        stamp_mode: form.stamp_mode.value,
        stamp_value: Number(form.stamp_value.value || 1),
        stamp_target: Number(form.stamp_target.value || 10),
        stamp_reward_text: form.stamp_reward_text.value,
        stamp_reward_value: Number(form.stamp_reward_value.value || 15000),
        stamp_sticker_url: state.stampStickerUrlDraft || "",
        promo_banners: bannersList,
        promo_slide_interval_ms: intervalMs,
      }),
    });

    const keptUrls = [
      headerLogoVal,
      headerBannerVal,
      notifIconVal,
      appIconVal,
      ogImgVal,
      state.qrisUrlDraft,
      state.stampStickerUrlDraft,
      state.notifSoundDraft,
      state.customerNotifSoundDraft,
      ...bannersList.map((b) => b.image_url),
    ].filter(Boolean);

    if (typeof cleanupPendingUploadedAssets === "function") {
      await cleanupPendingUploadedAssets(keptUrls);
    }

    await fetchAdminData();
    state.notifSoundDraft = state.store.notif_sound || "chime";
    state.customerNotifSoundDraft = state.store.customer_notif_sound || "bell";
    state.stampStickerUrlDraft = state.store.stamp_sticker_url || "";
    state.promoBannersDraft = JSON.parse(JSON.stringify(state.store.promo_banners || []));
    state.storeNameDraft = state.store.store_name || "Hanin Cooking";
    state.storeSubtitleDraft = state.store.store_subtitle || "";
    state.headerLogoUrlDraft = state.store.header_logo_url || "";
    state.headerBannerUrlDraft = state.store.header_banner_url || "";
    state.notifIconUrlDraft = state.store.notif_icon_url || "";
    state.appIconUrlDraft = state.store.app_icon_url || "";
    state.siteUrlDraft = state.store.site_url || "";
    state.ogTitleDraft = state.store.og_title || "";
    state.ogDescriptionDraft = state.store.og_description || "";
    state.ogImageUrlDraft = state.store.og_image_url || "";

    const savedMs = typeof state.store.promo_slide_interval_ms === "number" ? state.store.promo_slide_interval_ms : 4500;
    state.promoSlideIntervalDraftSec = savedMs <= 0 ? 0 : Math.round((savedMs / 1000) * 10) / 10;
    if (typeof restartPromoAutoSlideTimer === "function") {
      restartPromoAutoSlideTimer();
    }
    if (typeof syncBrandMetadataToDocument === "function") {
      syncBrandMetadataToDocument();
    }
    showToast("Semua pengaturan toko, branding, ikon, preview link & sistem tersimpan!");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

function renderAdminStoreAndSystemTab() {
  const s = state.store;
  const activeSound = state.notifSoundDraft || s.notif_sound || "chime";
  const isCustomAudio = activeSound.startsWith("/") || activeSound.startsWith("http");
  const customerSoundActive = state.customerNotifSoundDraft || s.customer_notif_sound || "bell";
  const isCustomCustomerAudio = customerSoundActive.startsWith("/") || customerSoundActive.startsWith("http");
  const banners = getPromoBannersDraft();
  const intervalSec = getPromoSlideIntervalSecDraft();
  const stickerPreview = state.stampStickerUrlDraft || s.stamp_sticker_url || "";

  const storeNameVal = getStoreDraftValue("storeNameDraft", "store_name", "Hanin Cooking");
  const storeSubtitleVal = getStoreDraftValue("storeSubtitleDraft", "store_subtitle", "Nasi Daun Jeruk & Lauk Rumahan");
  const headerLogoPreview = getStoreDraftValue("headerLogoUrlDraft", "header_logo_url", "");
  const headerBannerPreview = getStoreDraftValue("headerBannerUrlDraft", "header_banner_url", "");
  const appIconPreview = getStoreDraftValue("appIconUrlDraft", "app_icon_url", "");
  const notifIconPreview = getStoreDraftValue("notifIconUrlDraft", "notif_icon_url", "");
  const siteUrlVal = getStoreDraftValue("siteUrlDraft", "site_url", "");
  const ogTitleVal = getStoreDraftValue("ogTitleDraft", "og_title", "");
  const ogDescVal = getStoreDraftValue("ogDescriptionDraft", "og_description", "");
  const ogImagePreview = getStoreDraftValue("ogImageUrlDraft", "og_image_url", "");

  const previewDomain = (siteUrlVal || window.location.origin || "hanincooking.com")
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");

  const intervalPresets = [
    { label: "3 dtk", sec: 3 },
    { label: "4.5 dtk", sec: 4.5 },
    { label: "6 dtk", sec: 6 },
    { label: "8 dtk", sec: 8 },
    { label: "10 dtk", sec: 10 },
    { label: "Mati (Manual)", sec: 0 },
  ];

  return `
    <form onsubmit="handleStoreUpdate(event)">
      <div class="kasir-section-card admin-stagger-item" style="--stagger-i:0;">
        <div class="section-heading">🏪 Status Operasional, Identitas & Header Toko</div>
        <div class="form-group" style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" id="storeOpenCheck" name="is_open" ${s.is_open ? "checked" : ""} style="width:20px; height:20px;" />
          <label for="storeOpenCheck" style="font-weight:700;">Toko Sedang BUKA (Terima Pesanan)</label>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">Nama Toko / Brand</label>
            <input
              type="text"
              name="store_name"
              class="form-input"
              value="${escapeHtml(storeNameVal)}"
              placeholder="Hanin Cooking"
              oninput="setStoreDraftValue('storeNameDraft', this.value, false)"
              required
            />
          </div>
          <div class="form-group">
            <label class="form-label">Subjudul / Tagline Header</label>
            <input
              type="text"
              name="store_subtitle"
              class="form-input"
              value="${escapeHtml(storeSubtitleVal)}"
              placeholder="Nasi Daun Jeruk & Lauk Rumahan"
              oninput="setStoreDraftValue('storeSubtitleDraft', this.value, false)"
            />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Pengumuman Banner Pelanggan</label>
          <textarea name="announcement" rows="2" class="form-textarea">${escapeHtml(s.announcement)}</textarea>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:8px;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Logo Header Toko (1:1)</label>
            <div
              class="dropzone-box"
              style="padding:10px;"
              onclick="document.getElementById('headerLogoInput').click()"
              ondragover="event.preventDefault(); this.classList.add('drag-over');"
              ondragleave="this.classList.remove('drag-over');"
              ondrop="event.preventDefault(); this.classList.remove('drag-over'); if(event.dataTransfer.files[0]) handleHeaderLogoFileSelected(event.dataTransfer.files[0]);"
            >
              ${
                headerLogoPreview
                  ? `<img src="${escapeHtml(headerLogoPreview)}" alt="Preview Logo Header" style="width:52px; height:52px; object-fit:cover; border-radius:12px; margin:0 auto 6px; display:block;" />`
                  : `<div style="font-size:24px; margin-bottom:2px;">🌿</div>`
              }
              <div style="font-size:12px; font-weight:700; color:var(--emerald-dark);">
                ${state.isUploadingAsset ? "Mengunggah..." : "Pilih Logo Header"}
              </div>
              <div style="font-size:10.5px; color:var(--text-muted);">Kosong = Ikon 🌿 bawaan</div>
            </div>
            <input
              type="file"
              id="headerLogoInput"
              accept="image/*"
              class="hidden"
              onchange="if(this.files[0]) handleHeaderLogoFileSelected(this.files[0]); this.value='';"
            />
            ${
              headerLogoPreview
                ? `<button type="button" class="btn-danger-outline" style="margin-top:6px; width:100%; font-size:11.5px;" onclick="clearStoreAssetDraft('headerLogoUrlDraft', 'header_logo_url')">Hapus Logo</button>`
                : ""
            }
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Banner Latar Header (Landscape)</label>
            <div
              class="dropzone-box"
              style="padding:10px;"
              onclick="document.getElementById('headerBannerInput').click()"
              ondragover="event.preventDefault(); this.classList.add('drag-over');"
              ondragleave="this.classList.remove('drag-over');"
              ondrop="event.preventDefault(); this.classList.remove('drag-over'); if(event.dataTransfer.files[0]) handleHeaderBannerFileSelected(event.dataTransfer.files[0]);"
            >
              ${
                headerBannerPreview
                  ? `<img src="${escapeHtml(headerBannerPreview)}" alt="Preview Banner Header" style="width:100%; height:52px; object-fit:cover; border-radius:8px; margin:0 auto 6px; display:block;" />`
                  : `<div style="font-size:24px; margin-bottom:2px;">🏞️</div>`
              }
              <div style="font-size:12px; font-weight:700; color:var(--emerald-dark);">
                ${state.isUploadingAsset ? "Mengunggah..." : "Pilih Banner Header"}
              </div>
              <div style="font-size:10.5px; color:var(--text-muted);">Opsional latar atas beranda</div>
            </div>
            <input
              type="file"
              id="headerBannerInput"
              accept="image/*"
              class="hidden"
              onchange="if(this.files[0]) handleHeaderBannerFileSelected(this.files[0]); this.value='';"
            />
            ${
              headerBannerPreview
                ? `<button type="button" class="btn-danger-outline" style="margin-top:6px; width:100%; font-size:11.5px;" onclick="clearStoreAssetDraft('headerBannerUrlDraft', 'header_banner_url')">Hapus Banner</button>`
                : ""
            }
          </div>
        </div>
      </div>

      <div class="kasir-section-card admin-stagger-item" style="--stagger-i:1;">
        <div class="section-heading">🔗 Ikon Aplikasi, Notifikasi & Preview Link URL (WhatsApp)</div>
        <p style="font-size:12px; color:var(--text-muted); margin:-4px 0 12px;">
          Atur ikon tab browser/PWA, ikon pop-up notifikasi HP, serta kartu pratinjau (Open Graph) saat link web dibagikan di WhatsApp, Telegram, atau media sosial.
        </p>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Ikon Aplikasi / PWA (1:1)</label>
            <div
              class="dropzone-box"
              style="padding:10px;"
              onclick="document.getElementById('appIconInput').click()"
              ondragover="event.preventDefault(); this.classList.add('drag-over');"
              ondragleave="this.classList.remove('drag-over');"
              ondrop="event.preventDefault(); this.classList.remove('drag-over'); if(event.dataTransfer.files[0]) handleAppIconFileSelected(event.dataTransfer.files[0]);"
            >
              ${
                appIconPreview
                  ? `<img src="${escapeHtml(appIconPreview)}" alt="Preview Ikon Aplikasi" style="width:52px; height:52px; object-fit:cover; border-radius:12px; margin:0 auto 6px; display:block;" />`
                  : `<div style="font-size:24px; margin-bottom:2px;">📲</div>`
              }
              <div style="font-size:12px; font-weight:700; color:var(--emerald-dark);">
                ${state.isUploadingAsset ? "Mengunggah..." : "Pilih Ikon Aplikasi"}
              </div>
              <div style="font-size:10.5px; color:var(--text-muted);">Favicon & Install Home Screen</div>
            </div>
            <input
              type="file"
              id="appIconInput"
              accept="image/*"
              class="hidden"
              onchange="if(this.files[0]) handleAppIconFileSelected(this.files[0]); this.value='';"
            />
            ${
              appIconPreview
                ? `<button type="button" class="btn-danger-outline" style="margin-top:6px; width:100%; font-size:11.5px;" onclick="clearStoreAssetDraft('appIconUrlDraft', 'app_icon_url')">Hapus Ikon App</button>`
                : ""
            }
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Ikon Notifikasi HP (1:1)</label>
            <div
              class="dropzone-box"
              style="padding:10px;"
              onclick="document.getElementById('notifIconInput').click()"
              ondragover="event.preventDefault(); this.classList.add('drag-over');"
              ondragleave="this.classList.remove('drag-over');"
              ondrop="event.preventDefault(); this.classList.remove('drag-over'); if(event.dataTransfer.files[0]) handleNotifIconFileSelected(event.dataTransfer.files[0]);"
            >
              ${
                notifIconPreview
                  ? `<img src="${escapeHtml(notifIconPreview)}" alt="Preview Ikon Notifikasi" style="width:52px; height:52px; object-fit:cover; border-radius:12px; margin:0 auto 6px; display:block;" />`
                  : `<div style="font-size:24px; margin-bottom:2px;">🔔</div>`
              }
              <div style="font-size:12px; font-weight:700; color:var(--emerald-dark);">
                ${state.isUploadingAsset ? "Mengunggah..." : "Pilih Ikon Notifikasi"}
              </div>
              <div style="font-size:10.5px; color:var(--text-muted);">Muncul di bar notifikasi HP</div>
            </div>
            <input
              type="file"
              id="notifIconInput"
              accept="image/*"
              class="hidden"
              onchange="if(this.files[0]) handleNotifIconFileSelected(this.files[0]); this.value='';"
            />
            ${
              notifIconPreview
                ? `<button type="button" class="btn-danger-outline" style="margin-top:6px; width:100%; font-size:11.5px;" onclick="clearStoreAssetDraft('notifIconUrlDraft', 'notif_icon_url')">Hapus Ikon Notif</button>`
                : ""
            }
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">URL Publik Website / Domain (Penting untuk Preview Gambar WhatsApp)</label>
          <input
            type="url"
            name="site_url"
            class="form-input mono"
            style="font-size:12.5px;"
            value="${escapeHtml(siteUrlVal)}"
            placeholder="https://hanincooking.com"
            oninput="setStoreDraftValue('siteUrlDraft', this.value, false)"
          />
          <div style="font-size:11px; color:var(--text-muted); margin-top:3px;">
            Isi alamat HTTPS publik agar gambar thumbnail link terbaca sempurna oleh WhatsApp & Telegram.
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Judul Preview Link URL (Open Graph Title)</label>
          <input
            type="text"
            name="og_title"
            class="form-input"
            value="${escapeHtml(ogTitleVal)}"
            placeholder="Hanin Cooking — Nasi Daun Jeruk & Lauk Rumahan"
            oninput="setStoreDraftValue('ogTitleDraft', this.value, false)"
          />
        </div>

        <div class="form-group">
          <label class="form-label">Deskripsi Preview Link URL (Open Graph Description)</label>
          <textarea
            name="og_description"
            rows="2"
            class="form-textarea"
            placeholder="Pesan Nasi Daun Jeruk hangat & aneka lauk rumahan langsung dari HP..."
            oninput="setStoreDraftValue('ogDescriptionDraft', this.value, false)"
          >${escapeHtml(ogDescVal)}</textarea>
        </div>

        <div class="form-group">
          <label class="form-label">Gambar Thumbnail Preview Link URL (Rasio 1.91:1 / Landscape)</label>
          <div
            class="dropzone-box"
            onclick="document.getElementById('ogImageInput').click()"
            ondragover="event.preventDefault(); this.classList.add('drag-over');"
            ondragleave="this.classList.remove('drag-over');"
            ondrop="event.preventDefault(); this.classList.remove('drag-over'); if(event.dataTransfer.files[0]) handleOgImageFileSelected(event.dataTransfer.files[0]);"
          >
            ${
              ogImagePreview
                ? `<img src="${escapeHtml(ogImagePreview)}" alt="Preview Open Graph" style="width:100%; max-height:150px; object-fit:cover; border-radius:10px; margin-bottom:6px; display:block;" />`
                : `<div style="font-size:28px; margin-bottom:4px;">🌐</div>`
            }
            <div style="font-size:13px; font-weight:700; color:var(--emerald-dark);">
              ${state.isUploadingAsset ? "Mengunggah thumbnail..." : "Klik Pilih / Tarik Gambar Thumbnail Link URL"}
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
              Disarankan ukuran 1200×630 px (JPG/PNG) untuk tampilan optimal di WhatsApp
            </div>
          </div>
          <input
            type="file"
            id="ogImageInput"
            accept="image/*"
            class="hidden"
            onchange="if(this.files[0]) handleOgImageFileSelected(this.files[0]); this.value='';"
          />
          ${
            ogImagePreview
              ? `<button type="button" class="btn-danger-outline" style="margin-top:6px;" onclick="clearStoreAssetDraft('ogImageUrlDraft', 'og_image_url')">Hapus Gambar Preview Link</button>`
              : ""
          }
        </div>

        <div style="background:#ECE5DD; border-radius:12px; padding:10px; border:1px solid #D5CEC4;">
          <div style="font-size:10.5px; font-weight:800; color:#54656F; margin-bottom:6px; text-transform:uppercase; letter-spacing:0.04em;">
            👁️ Simulasi Kartu Preview Link WhatsApp
          </div>
          <div style="background:#FFFFFF; border-radius:10px; overflow:hidden; box-shadow:0 1px 3px rgba(0,0,0,0.08);">
            ${
              ogImagePreview
                ? `<img src="${escapeHtml(ogImagePreview)}" alt="Simulasi OG" style="width:100%; aspect-ratio:1.91/1; object-fit:cover; display:block;" />`
                : ""
            }
            <div style="padding:8px 10px;">
              <div style="font-size:13px; font-weight:700; color:#111B21; line-height:1.3;">
                ${escapeHtml(ogTitleVal || storeNameVal)}
              </div>
              <div style="font-size:11.5px; color:#667781; margin-top:2px; line-height:1.35;">
                ${escapeHtml(ogDescVal || storeSubtitleVal)}
              </div>
              <div class="mono" style="font-size:10.5px; color:#8696A0; margin-top:4px;">
                ${escapeHtml(previewDomain)}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="kasir-section-card admin-stagger-item" style="--stagger-i:2;">
        <div class="section-heading">
          <span>🖼️ Banner Slide Promo & Event (Halaman Profil)</span>
          <span class="mono" style="font-size:11.5px; color:var(--text-muted);">${banners.length} slide</span>
        </div>

        <div style="background:#FAF7F0; border:1px solid var(--border-subtle); border-radius:12px; padding:10px 12px; margin-bottom:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
            <label class="form-label" style="margin:0;">⏱️ Kecepatan Geser Otomatis (Auto-Slide)</label>
            <span class="mono" style="font-size:12px; font-weight:800; color:var(--emerald-dark);">
              ${intervalSec <= 0 ? "Nonaktif (Manual)" : `${intervalSec} detik / slide`}
            </span>
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
            ${intervalPresets
              .map((preset) => {
                const isSelected = Math.abs(intervalSec - preset.sec) < 0.05;
                return `
                  <button
                    type="button"
                    class="cat-chip ${isSelected ? "active" : ""}"
                    style="padding:5px 10px; font-size:12px;"
                    onclick="setPromoSlideIntervalSecDraft(${preset.sec}, true)"
                  >
                    ${preset.label}
                  </button>
                `;
              })
              .join("")}
          </div>

          <div style="display:flex; align-items:center; gap:8px;">
            <input
              type="number"
              step="0.5"
              min="0"
              max="60"
              class="form-input mono"
              style="width:110px; padding:6px 10px; font-size:13px;"
              value="${intervalSec}"
              oninput="setPromoSlideIntervalSecDraft(this.value, false)"
              onchange="setPromoSlideIntervalSecDraft(this.value, true)"
            />
            <span style="font-size:11.5px; color:var(--text-muted);">
              Detik per slide (Isi <strong>0</strong> jika ingin geser manual saja, minimal 1 detik).
            </span>
          </div>
        </div>

        <div
          class="dropzone-box"
          onclick="document.getElementById('promoBannerPhotoInput').click()"
          ondragover="event.preventDefault(); this.classList.add('drag-over');"
          ondragleave="this.classList.remove('drag-over');"
          ondrop="event.preventDefault(); this.classList.remove('drag-over'); if(event.dataTransfer.files[0]) handlePromoBannerFileSelected(event.dataTransfer.files[0]);"
        >
          <div style="font-size:28px; margin-bottom:4px;">🖼️</div>
          <div style="font-size:13px; font-weight:700; color:var(--emerald-dark);">
            ${state.isUploadingAsset ? "Mengunggah banner..." : "+ Tambah Slide Banner Promo / Event"}
          </div>
          <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
            Klik pilih galeri HP atau tarik gambar ke sini (Rasio landscape 16:7 disarankan)
          </div>
        </div>
        <input
          type="file"
          id="promoBannerPhotoInput"
          accept="image/*"
          class="hidden"
          onchange="if(this.files[0]) handlePromoBannerFileSelected(this.files[0]); this.value='';"
        />

        ${
          banners.length === 0
            ? `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px 6px 2px;">
                Belum ada banner slide. Bagian banner di halaman profil pelanggan akan otomatis disembunyikan sampai ada slide aktif.
              </div>`
            : `
              <div style="display:flex; flex-direction:column; gap:10px; margin-top:12px;">
                ${banners
                  .map(
                    (b, idx) => `
                    <div style="border:1px solid var(--border-subtle); border-radius:12px; padding:10px; background:#FAF7F0;">
                      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; gap:6px;">
                        <span class="mono" style="font-size:12px; font-weight:800; color:var(--emerald-dark);">
                          Slide #${idx + 1}
                        </span>
                        <div style="display:flex; gap:4px; align-items:center;">
                          <button type="button" class="btn-secondary" style="padding:3px 8px; font-size:12px;" ${idx === 0 ? "disabled" : ""} onclick="movePromoBanner(${idx}, -1)" title="Geser Naik">⬆</button>
                          <button type="button" class="btn-secondary" style="padding:3px 8px; font-size:12px;" ${idx === banners.length - 1 ? "disabled" : ""} onclick="movePromoBanner(${idx}, 1)" title="Geser Turun">⬇</button>
                          <button type="button" class="btn-danger-outline" style="padding:3px 8px; font-size:12px;" onclick="removePromoBanner(${idx})">🗑️ Hapus</button>
                        </div>
                      </div>

                      <div style="width:100%; aspect-ratio:16/7; border-radius:10px; overflow:hidden; background:#E5E7EB; margin-bottom:8px;">
                        <img
                          src="${escapeHtml(b.image_url)}"
                          alt="Banner Slide ${idx + 1}"
                          style="width:100%; height:100%; object-fit:cover; display:block;"
                        />
                      </div>

                      <div style="display:grid; grid-template-columns:125px 1fr; gap:8px; margin-bottom:8px;">
                        <div>
                          <label class="form-label" style="font-size:11px;">Label</label>
                          <select
                            class="form-select"
                            style="padding:7px 8px; font-size:12.5px;"
                            onchange="updatePromoBannerField(${idx}, 'tag', this.value)"
                          >
                            <option value="Promo" ${b.tag === "Promo" ? "selected" : ""}>🔥 Promo</option>
                            <option value="Event" ${b.tag === "Event" ? "selected" : ""}>🎉 Event</option>
                            <option value="Menu Baru" ${b.tag === "Menu Baru" ? "selected" : ""}>🍛 Menu Baru</option>
                            <option value="Info" ${b.tag === "Info" ? "selected" : ""}>📢 Info</option>
                          </select>
                        </div>
                        <div>
                          <label class="form-label" style="font-size:11px;">Judul / Keterangan Singkat (Opsional)</label>
                          <input
                            type="text"
                            class="form-input"
                            style="padding:7px 10px; font-size:12.5px;"
                            placeholder="Contoh: Diskon Spesial Jumat Berkah"
                            value="${escapeHtml(b.title || "")}"
                            oninput="updatePromoBannerField(${idx}, 'title', this.value)"
                          />
                        </div>
                      </div>

                      <label style="display:flex; align-items:center; gap:8px; font-size:12.5px; font-weight:700; cursor:pointer;">
                        <input
                          type="checkbox"
                          ${b.is_active !== false ? "checked" : ""}
                          onchange="updatePromoBannerField(${idx}, 'is_active', this.checked)"
                        />
                        <span>Aktif (Tampilkan di Profil Pelanggan)</span>
                      </label>
                    </div>
                  `
                  )
                  .join("")}
              </div>
            `
        }
      </div>

      <div class="kasir-section-card admin-stagger-item" style="--stagger-i:3;">
        <div class="section-heading">📱 Pengaturan Gambar QRIS Pembayaran</div>
        <div
          class="dropzone-box"
          onclick="document.getElementById('qrisPhotoInput').click()"
          ondragover="event.preventDefault(); this.classList.add('drag-over');"
          ondragleave="this.classList.remove('drag-over');"
          ondrop="event.preventDefault(); this.classList.remove('drag-over'); if(event.dataTransfer.files[0]) handleQrisFileSelected(event.dataTransfer.files[0]);"
        >
          ${
            state.qrisUrlDraft
              ? `<img src="${escapeHtml(state.qrisUrlDraft)}" alt="Preview QRIS" class="dropzone-preview" style="width:140px; height:140px;" />`
              : `<div style="font-size:30px; margin-bottom:4px;">📷</div>`
          }
          <div style="font-size:13px; font-weight:700; color:var(--emerald-dark);">
            ${state.isUploadingAsset ? "Mengunggah QRIS..." : "Klik untuk Pilih Gambar QRIS dari Galeri / Drag & Drop"}
          </div>
          <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
            Gambar ini otomatis muncul & bisa diunduh pelanggan saat memilih bayar QRIS.
          </div>
        </div>
        <input
          type="file"
          id="qrisPhotoInput"
          accept="image/*"
          class="hidden"
          onchange="if(this.files[0]) handleQrisFileSelected(this.files[0]); this.value='';"
        />
        ${
          state.qrisUrlDraft
            ? `<button type="button" class="btn-danger-outline" style="margin-top:8px;" onclick="handleClearQrisDraft()">Hapus Gambar QRIS</button>`
            : ""
        }
      </div>

      <div class="kasir-section-card admin-stagger-item" style="--stagger-i:4;">
        <div class="section-heading">🌿 Pengaturan Loyalty Card, Stiker & Klaim Voucher</div>
        <div class="form-group" style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" id="stampEnabledCheck" name="stamp_enabled" ${s.stamp_enabled ? "checked" : ""} style="width:18px; height:18px;" />
          <label for="stampEnabledCheck" style="font-weight:700;">Aktifkan Sistem Stamp Loyalitas Member</label>
        </div>

        <div class="form-group">
          <label class="form-label">Gambar Stiker Stamp (PNG / JPG / WEBP)</label>
          <div
            class="dropzone-box"
            style="padding:12px;"
            onclick="document.getElementById('stampStickerInput').click()"
            ondragover="event.preventDefault(); this.classList.add('drag-over');"
            ondragleave="this.classList.remove('drag-over');"
            ondrop="event.preventDefault(); this.classList.remove('drag-over'); if(event.dataTransfer.files[0]) handleStampStickerFileSelected(event.dataTransfer.files[0]);"
          >
            ${
              stickerPreview
                ? `<img src="${escapeHtml(stickerPreview)}" alt="Preview Stiker Stamp" style="width:54px; height:54px; object-fit:contain; margin:0 auto 6px; display:block;" />`
                : `<div style="font-size:24px; margin-bottom:2px;">🌿</div>`
            }
            <div style="font-size:12.5px; font-weight:700; color:var(--emerald-dark);">
              ${state.isUploadingAsset ? "Mengunggah stiker..." : "Klik Pilih / Tarik Gambar Stiker Stamp"}
            </div>
            <div style="font-size:11px; color:var(--text-muted);">Kosongkan jika ingin memakai ikon daun 🌿 bawaan</div>
          </div>
          <input
            type="file"
            id="stampStickerInput"
            accept="image/*"
            class="hidden"
            onchange="if(this.files[0]) handleStampStickerFileSelected(this.files[0]); this.value='';"
          />
          ${
            stickerPreview
              ? `<button type="button" class="btn-danger-outline" style="margin-top:6px;" onclick="handleClearStampStickerDraft()">Hapus Gambar Stiker</button>`
              : ""
          }
        </div>

        <div class="form-group">
          <label class="form-label">Cara Mendapatkan Stamp</label>
          <select name="stamp_mode" class="form-select">
            <option value="per_item" ${s.stamp_mode === "per_item" ? "selected" : ""}>Per Porsi Menu Bertanda Stamp (+Nilai Stamp x Porsi)</option>
            <option value="min_spend" ${s.stamp_mode === "min_spend" ? "selected" : ""}>Kelipatan Total Belanja Rp (+1 Stamp per Kelipatan)</option>
          </select>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">Nilai Stamp / Kelipatan Rp</label>
            <input type="number" name="stamp_value" min="1" class="form-input mono" value="${s.stamp_value || 1}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Target Klaim Voucher (Stamp)</label>
            <input type="number" name="stamp_target" min="1" class="form-input mono" value="${s.stamp_target || 10}" required />
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">Potongan Voucher Hasil Klaim (Rp)</label>
            <input type="number" name="stamp_reward_value" min="0" step="500" class="form-input mono" value="${s.stamp_reward_value ?? 15000}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Label Hadiah di Kartu</label>
            <input type="text" name="stamp_reward_text" class="form-input" value="${escapeHtml(s.stamp_reward_text || "")}" />
          </div>
        </div>
      </div>

      <div class="kasir-section-card admin-stagger-item" style="--stagger-i:5;">
        <div class="section-heading">🔔 Pengaturan Notifikasi & Suara</div>
        <div class="form-group" style="display:flex; align-items:center; gap:10px;">
          <input type="checkbox" id="notifReqCheck" name="notif_required" ${s.notif_required ? "checked" : ""} style="width:18px; height:18px;" />
          <label for="notifReqCheck" style="font-weight:700;">Wajibkan Banner Aktifkan Notifikasi di Semua Perangkat</label>
        </div>

        <div style="border:1px solid var(--border-subtle); border-radius:12px; padding:10px 12px; margin-bottom:12px;">
          <div style="font-weight:800; font-size:13px; margin-bottom:8px;">📥 Suara Orderan Masuk (Dapur & Admin)</div>
          <div class="form-group">
            <label class="form-label">Pilih Nada Suara Orderan Masuk</label>
            <div style="display:flex; gap:8px;">
              <select
                name="notif_sound_select"
                class="form-select"
                onchange="state.notifSoundDraft = this.value; playOrderSound(this.value); render();"
              >
                <option value="chime" ${activeSound === "chime" ? "selected" : ""}>🎵 Chime Lembut (Bawaan)</option>
                <option value="bell" ${activeSound === "bell" ? "selected" : ""}>🛎️ Bel Kasir Ting-Tong</option>
                <option value="alarm" ${activeSound === "alarm" ? "selected" : ""}>🚨 Alarm Dapur Tegas</option>
                ${isCustomAudio ? `<option value="${escapeHtml(activeSound)}" selected>🎧 Audio Kustom Terunggah</option>` : ""}
              </select>
              <button type="button" class="btn-secondary" style="white-space:nowrap;" onclick="playOrderSound(state.notifSoundDraft || state.store.notif_sound)">
                ▶ Tes
              </button>
            </div>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Atau Unggah Suara Sendiri (MP3 / WAV / OGG)</label>
            <div style="display:flex; gap:8px; align-items:center;">
              <button type="button" class="btn-secondary" onclick="document.getElementById('notifAudioInput').click()">
                📁 Pilih File Audio
              </button>
              <span style="font-size:11.5px; color:var(--text-muted);">
                ${isCustomAudio ? "File audio kustom siap dipakai" : "Belum memilih audio kustom"}
              </span>
            </div>
            <input
              type="file"
              id="notifAudioInput"
              accept="audio/*"
              class="hidden"
              onchange="if(this.files[0]) handleNotifAudioSelected(this.files[0]); this.value='';"
            />
          </div>
        </div>

        <div style="border:1px solid var(--border-subtle); border-radius:12px; padding:10px 12px; margin-bottom:12px;">
          <div style="font-weight:800; font-size:13px; margin-bottom:2px;">🛵 Suara Notifikasi Pesanan Diproses (Pelanggan)</div>
          <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:8px;">
            Bawaan untuk pelanggan saat pesanan dimasak, diantar, atau selesai. Pelanggan tetap bisa mengganti suara dan volume sendiri di menu Profile.
          </div>
          <div class="form-group">
            <label class="form-label">Pilih Nada Suara Status Pesanan</label>
            <div style="display:flex; gap:8px;">
              <select
                name="customer_notif_sound_select"
                class="form-select"
                onchange="state.customerNotifSoundDraft = this.value; playOrderSound(this.value); render();"
              >
                <option value="chime" ${customerSoundActive === "chime" ? "selected" : ""}>🎵 Chime Lembut</option>
                <option value="bell" ${customerSoundActive === "bell" ? "selected" : ""}>🛎️ Bel Kasir Ting-Tong (Bawaan)</option>
                <option value="alarm" ${customerSoundActive === "alarm" ? "selected" : ""}>🚨 Alarm Tegas</option>
                ${isCustomCustomerAudio ? `<option value="${escapeHtml(customerSoundActive)}" selected>🎧 Audio Kustom Terunggah</option>` : ""}
              </select>
              <button type="button" class="btn-secondary" style="white-space:nowrap;" onclick="playOrderSound(state.customerNotifSoundDraft || state.store.customer_notif_sound)">
                ▶ Tes
              </button>
            </div>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Atau Unggah Suara Sendiri (MP3 / WAV / OGG)</label>
            <div style="display:flex; gap:8px; align-items:center;">
              <button type="button" class="btn-secondary" onclick="document.getElementById('customerNotifAudioInput').click()">
                📁 Pilih File Audio
              </button>
              <span style="font-size:11.5px; color:var(--text-muted);">
                ${isCustomCustomerAudio ? "File audio kustom siap dipakai" : "Belum memilih audio kustom"}
              </span>
            </div>
            <input
              type="file"
              id="customerNotifAudioInput"
              accept="audio/*"
              class="hidden"
              onchange="if(this.files[0]) handleCustomerNotifAudioSelected(this.files[0]); this.value='';"
            />
          </div>
        </div>

        ${renderNotificationToolsCard({ showDownload: true })}
      </div>

      <button type="submit" class="btn-primary" ${state.isUploadingAsset ? "disabled" : ""}>
        💾 Simpan Semua Pengaturan Sistem
      </button>
    </form>
  `;
}

