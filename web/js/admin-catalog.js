/* Modul ini menangani manajemen katalog menu, varian terstruktur, dan voucher diskon admin. */

/* ==================== EDITOR VARIAN MENU TERSTRUKTUR (OPSI B) ==================== */

function parseMenuVariantsDraft(menu) {
  if (!menu) return [];
  let source = null;
  if (Array.isArray(menu.variants)) {
    source = menu.variants;
  } else {
    const raw = String(menu.variants_json || "").trim();
    if (!raw || raw === "[]") return [];
    try {
      source = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(source)) return [];

  return source.map((g) => ({
    name: String(g && g.name ? g.name : ""),
    required: Boolean(g && g.required),
    options: Array.isArray(g && g.options) && g.options.length > 0
      ? g.options.map((o) => ({
          label: String(o && o.label ? o.label : ""),
          price_delta: Math.max(0, Number(o && o.price_delta ? o.price_delta : 0)),
        }))
      : [{ label: "", price_delta: 0 }],
  }));
}

function normalizeMenuVariantsForSave(groupsDraft) {
  if (!Array.isArray(groupsDraft)) return [];
  return groupsDraft
    .map((g) => ({
      name: String(g && g.name ? g.name : "").trim(),
      required: Boolean(g && g.required),
      options: Array.isArray(g && g.options)
        ? g.options
            .map((o) => ({
              label: String(o && o.label ? o.label : "").trim(),
              price_delta: Math.max(0, Math.floor(Number(o && o.price_delta ? o.price_delta : 0))),
            }))
            .filter((o) => o.label.length > 0)
        : [],
    }))
    .filter((g) => g.name.length > 0 && g.options.length > 0);
}

function addMenuVariantGroupDraft() {
  if (!Array.isArray(state.menuVariantsDraft)) {
    state.menuVariantsDraft = [];
  }
  state.menuVariantsDraft.push({
    name: "",
    required: true,
    options: [
      { label: "", price_delta: 0 },
      { label: "", price_delta: 0 },
    ],
  });
  render();
}

function removeMenuVariantGroupDraft(groupIdx) {
  if (!Array.isArray(state.menuVariantsDraft)) return;
  state.menuVariantsDraft.splice(Number(groupIdx), 1);
  render();
}

function updateMenuVariantGroupField(groupIdx, field, value) {
  if (!Array.isArray(state.menuVariantsDraft)) return;
  const grp = state.menuVariantsDraft[Number(groupIdx)];
  if (!grp) return;
  if (field === "required") {
    grp.required = Boolean(value);
  } else if (field === "name") {
    grp.name = String(value || "");
  }
}

function addMenuVariantOptionDraft(groupIdx) {
  if (!Array.isArray(state.menuVariantsDraft)) return;
  const grp = state.menuVariantsDraft[Number(groupIdx)];
  if (!grp) return;
  if (!Array.isArray(grp.options)) grp.options = [];
  grp.options.push({ label: "", price_delta: 0 });
  render();
}

function removeMenuVariantOptionDraft(groupIdx, optIdx) {
  if (!Array.isArray(state.menuVariantsDraft)) return;
  const grp = state.menuVariantsDraft[Number(groupIdx)];
  if (!grp || !Array.isArray(grp.options)) return;
  grp.options.splice(Number(optIdx), 1);
  if (grp.options.length === 0) {
    grp.options.push({ label: "", price_delta: 0 });
  }
  render();
}

function updateMenuVariantOptionField(groupIdx, optIdx, field, value) {
  if (!Array.isArray(state.menuVariantsDraft)) return;
  const grp = state.menuVariantsDraft[Number(groupIdx)];
  if (!grp || !Array.isArray(grp.options)) return;
  const opt = grp.options[Number(optIdx)];
  if (!opt) return;
  if (field === "label") {
    opt.label = String(value || "");
  } else if (field === "price_delta") {
    opt.price_delta = Math.max(0, Math.floor(Number(value || 0)));
  }
}

function renderMenuVariantsEditorSection() {
  const groups = Array.isArray(state.menuVariantsDraft) ? state.menuVariantsDraft : [];

  return `
    <div class="form-group" style="background:#F8FAFC; border:1px solid var(--border); border-radius:12px; padding:11px 12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
        <div>
          <strong style="font-size:13px; color:var(--emerald-dark);">🍽️ Varian Menu Terstruktur (Opsional)</strong>
          <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
            Contoh grup: <em>Level Pedas</em>, <em>Pilihan Sambal</em>, atau <em>Topping Tambahan</em> dengan harga ekstra (+Rp).
          </div>
        </div>
        <button type="button" class="btn-secondary" style="padding:6px 10px; font-size:12px;" onclick="addMenuVariantGroupDraft()">
          + Tambah Grup Varian
        </button>
      </div>

      ${
        groups.length === 0
          ? `<div style="font-size:12px; color:var(--text-muted); padding:6px 2px;">
              Belum ada varian. Pelanggan langsung memesan menu dengan harga dasar.
            </div>`
          : groups
              .map(
                (grp, gIdx) => `
                  <div style="background:#FFFFFF; border:1px solid var(--border-subtle); border-radius:10px; padding:10px; margin-top:8px;">
                    <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">
                      <input
                        type="text"
                        class="form-input"
                        style="flex:1;"
                        placeholder="Nama Grup (misal: Level Pedas)"
                        value="${escapeHtml(grp.name || "")}"
                        oninput="updateMenuVariantGroupField(${gIdx}, 'name', this.value)"
                      />
                      <button
                        type="button"
                        class="btn-danger-outline"
                        style="padding:7px 10px; font-size:11.5px; white-space:nowrap;"
                        onclick="removeMenuVariantGroupDraft(${gIdx})"
                      >
                        Hapus Grup
                      </button>
                    </div>

                    <label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; color:var(--emerald-dark); margin-bottom:8px; cursor:pointer;">
                      <input
                        type="checkbox"
                        ${grp.required ? "checked" : ""}
                        onchange="updateMenuVariantGroupField(${gIdx}, 'required', this.checked)"
                      />
                      <span>Wajib pilih salah satu saat memesan</span>
                    </label>

                    <div style="display:flex; flex-direction:column; gap:6px;">
                      ${(grp.options || [])
                        .map(
                          (opt, oIdx) => `
                            <div style="display:grid; grid-template-columns:1fr 115px auto; gap:6px; align-items:center;">
                              <input
                                type="text"
                                class="form-input"
                                style="padding:7px 9px; font-size:12.5px;"
                                placeholder="Nama opsi (misal: Pedas Sedang)"
                                value="${escapeHtml(opt.label || "")}"
                                oninput="updateMenuVariantOptionField(${gIdx}, ${oIdx}, 'label', this.value)"
                              />
                              <input
                                type="number"
                                min="0"
                                step="500"
                                class="form-input mono"
                                style="padding:7px 9px; font-size:12.5px;"
                                placeholder="+Rp 0"
                                title="Tambahan harga (Rp), isi 0 jika gratis"
                                value="${Number(opt.price_delta || 0)}"
                                oninput="updateMenuVariantOptionField(${gIdx}, ${oIdx}, 'price_delta', this.value)"
                              />
                              <button
                                type="button"
                                class="btn-secondary"
                                style="padding:6px 9px; font-size:11.5px; color:var(--danger);"
                                title="Hapus opsi ini"
                                onclick="removeMenuVariantOptionDraft(${gIdx}, ${oIdx})"
                              >
                                ✕
                              </button>
                            </div>
                          `
                        )
                        .join("")}
                    </div>

                    <button
                      type="button"
                      class="btn-secondary"
                      style="margin-top:7px; padding:5px 10px; font-size:11.5px;"
                      onclick="addMenuVariantOptionDraft(${gIdx})"
                    >
                      + Tambah Opsi Pilihan
                    </button>
                  </div>
                `
              )
              .join("")
      }
    </div>
  `;
}

/* ==================== MANAJEMEN FOTO & CRUD MENU ==================== */

async function handleMenuFileSelected(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Harap pilih file gambar (JPG/PNG/WEBP)");
    return;
  }
  try {
    const prevDraft = state.menuImageDraft;
    const uploadedUrl = await uploadFileToServer(file, true, false, 900);
    await replaceDraftAssetUrl(prevDraft, uploadedUrl);
    state.menuImageDraft = uploadedUrl;
    showToast("Foto makanan berhasil diunggah!");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleClearMenuImageDraft() {
  const prevDraft = state.menuImageDraft;
  await replaceDraftAssetUrl(prevDraft, "");
  state.menuImageDraft = "";
  if (state.editingMenu) {
    state.editingMenu = { ...state.editingMenu, image_url: "" };
  }
  render();
}

async function handleMenuSave(event) {
  event.preventDefault();
  const form = event.target;
  const chosenImg = (state.menuImageDraft || form.image_url.value || "").trim();
  const normalizedVariants = normalizeMenuVariantsForSave(state.menuVariantsDraft);
  const payload = {
    name: form.name.value,
    category: form.category.value,
    description: form.description.value,
    price: Number(form.price.value),
    cost_price: Number(form.cost_price.value),
    image_url: chosenImg,
    daily_quota: Number(form.daily_quota.value),
    is_available: form.is_available.checked,
    earns_stamp: form.earns_stamp.checked,
    variants_json: JSON.stringify(normalizedVariants),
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
    if (typeof cleanupPendingUploadedAssets === "function") {
      await cleanupPendingUploadedAssets(chosenImg ? [chosenImg] : []);
    }
    state.editingMenu = null;
    state.menuImageDraft = "";
    state.menuVariantsDraft = [];
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleMoveMenu(menuId, direction) {
  const ordered = [...state.menus];
  const from = ordered.findIndex((m) => m.id === menuId);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ordered.length) return;

  [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
  const previousMenus = state.menus;
  state.menus = ordered;
  render();

  try {
    await apiFetch("/api/admin/menus/reorder", {
      method: "PUT",
      body: JSON.stringify({ ids: ordered.map((m) => m.id) }),
    });
  } catch (err) {
    state.menus = previousMenus;
    showToast(err.message);
    render();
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

function renderAdminMenusTab() {
  const activeImgPreview = state.menuImageDraft || state.editingMenu?.image_url || "";
  const earnsStampChecked = state.editingMenu ? state.editingMenu.earns_stamp !== false : true;

  return `
    <div class="kasir-section-card admin-stagger-item" style="--stagger-i:0;">
      <div class="section-heading">
        <span>${state.editingMenu ? `✏️ Edit Menu: ${escapeHtml(state.editingMenu.name)}` : "🍛 Tambah Menu Baru"}</span>
        ${state.editingMenu ? `<button type="button" class="btn-secondary" onclick="cancelEditMenu()">Batal Edit</button>` : ""}
      </div>
      <form onsubmit="handleMenuSave(event)">
        <div class="form-group">
          <label class="form-label">Foto Makanan (Drag & Drop di PC atau Pilih Galeri HP)</label>
          <div
            class="dropzone-box"
            onclick="document.getElementById('menuPhotoInput').click()"
            ondragover="event.preventDefault(); this.classList.add('drag-over');"
            ondragleave="this.classList.remove('drag-over');"
            ondrop="event.preventDefault(); this.classList.remove('drag-over'); if(event.dataTransfer.files[0]) handleMenuFileSelected(event.dataTransfer.files[0]);"
          >
            ${
              activeImgPreview
                ? `<img src="${escapeHtml(activeImgPreview)}" alt="Preview Menu" class="dropzone-preview" />`
                : `<div style="font-size:28px; margin-bottom:4px;">📸</div>`
            }
            <div style="font-size:13px; font-weight:700; color:var(--emerald-dark);">
              ${state.isUploadingAsset ? "Mengunggah foto..." : "Klik untuk Buka Galeri / Tarik Foto ke Sini"}
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">Mendukung JPG, PNG, WEBP</div>
          </div>
          ${
            activeImgPreview
              ? `<button type="button" class="btn-danger-outline" style="margin-top:6px;" onclick="handleClearMenuImageDraft()">🗑️ Hapus Foto Menu</button>`
              : ""
          }
          <input
            type="file"
            id="menuPhotoInput"
            accept="image/*"
            class="hidden"
            onchange="if(this.files[0]) handleMenuFileSelected(this.files[0]); this.value='';"
          />
          <input type="hidden" name="image_url" value="${escapeHtml(activeImgPreview)}" />
        </div>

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
            <input type="number" name="daily_quota" class="form-input mono" value="${state.editingMenu?.daily_quota ?? 30}" required />
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">Harga Jual Dasar (Rp)</label>
            <input type="number" name="price" class="form-input mono" value="${state.editingMenu?.price ?? 15000}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Modal / HPP (Rp)</label>
            <input type="number" name="cost_price" class="form-input mono" value="${state.editingMenu?.cost_price ?? 8500}" required />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Deskripsi Singkat</label>
          <input type="text" name="description" class="form-input" value="${escapeHtml(state.editingMenu?.description || "")}" />
        </div>

        ${renderMenuVariantsEditorSection()}

        <div class="form-group" style="display:flex; flex-direction:column; gap:8px; background:#FAF7F0; padding:10px 12px; border-radius:12px; border:1px solid var(--border-subtle);">
          <label style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:700; cursor:pointer; margin:0;">
            <input type="checkbox" name="earns_stamp" ${earnsStampChecked ? "checked" : ""} style="width:16px; height:16px;" />
            <span>🌿 Dapat Stamp Loyalitas (Tampil badge di pojok kanan atas menu)</span>
          </label>
          <label style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:700; cursor:pointer; margin:0;">
            <input type="checkbox" name="is_available" ${state.editingMenu ? (state.editingMenu.is_available ? "checked" : "") : "checked"} style="width:16px; height:16px;" />
            <span>✅ Menu Tersedia (Aktif)</span>
          </label>
        </div>
        <button type="submit" class="btn-primary" ${state.isUploadingAsset ? "disabled" : ""}>
          ${state.editingMenu ? "Update Menu" : "Simpan Menu Baru"}
        </button>
      </form>
    </div>

    <div class="kasir-section-card admin-stagger-item" style="--stagger-i:1; font-size:12.5px; color:var(--text-muted); padding:10px 13px;">
      Atur urutan tampil menu dengan tombol ▲ ▼. Pelanggan melihat menu sesuai urutan ini; menu yang habis otomatis turun ke bagian bawah.
    </div>

    ${state.menus
      .map((m, menuIndex) => {
        const parsedVariants = parseMenuVariantsDraft(m);
        return `
        <div class="kasir-section-card admin-stagger-item" style="--stagger-i:${Math.min(menuIndex + 2, 10)}; display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <div style="display:flex; align-items:center; gap:10px; min-width:0;">
            <div style="display:flex; flex-direction:column; align-items:center; gap:2px; flex-shrink:0;">
              <button type="button" class="btn-secondary" style="padding:2px 8px; line-height:1.2;" ${menuIndex === 0 ? "disabled" : ""} onclick="handleMoveMenu(${m.id}, -1)" aria-label="Naikkan urutan">▲</button>
              <span class="mono" style="font-size:11px; font-weight:700; color:var(--text-muted);">${menuIndex + 1}</span>
              <button type="button" class="btn-secondary" style="padding:2px 8px; line-height:1.2;" ${menuIndex === state.menus.length - 1 ? "disabled" : ""} onclick="handleMoveMenu(${m.id}, 1)" aria-label="Turunkan urutan">▼</button>
            </div>
            <div class="menu-thumb" style="width:54px; height:54px; border-radius:10px;">
              ${
                m.image_url
                  ? `<img src="${escapeHtml(m.image_url)}" alt="${escapeHtml(m.name)}" />`
                  : `<span style="font-size:22px;">${getCategoryEmoji(m.category)}</span>`
              }
            </div>
            <div style="min-width:0;">
              <div style="font-weight:800; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <span>${escapeHtml(m.name)}</span>
                ${
                  parsedVariants.length > 0
                    ? `<span class="badge" style="transform:none; background:#EFF6FF; color:#1D4ED8; font-size:10px;">🍽️ ${parsedVariants.length} Grup Varian</span>`
                    : ""
                }
                ${m.earns_stamp !== false ? `<span class="badge" style="transform:none; background:#ECFDF5; color:#065F46; font-size:10px;">🌿 Stamp</span>` : ""}
                ${!m.is_available ? `<span class="badge badge-cancelled" style="transform:none; font-size:10px;">Habis</span>` : ""}
              </div>
              <div class="mono" style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
                Jual ${formatRupiah(m.price)} • Modal ${formatRupiah(m.cost_price)} • Kuota ${m.daily_quota}
              </div>
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-shrink:0;">
            <button type="button" class="btn-secondary" onclick="startEditMenu(${m.id})">Edit</button>
            <button type="button" class="btn-danger-outline" onclick="handleDeleteMenu(${m.id})">Hapus</button>
          </div>
        </div>
      `;
      })
      .join("")}
  `;
}

/* ==================== MANAJEMEN KODE VOUCHER DISKON ==================== */

async function handleVoucherSave(event) {
  event.preventDefault();
  const form = event.target;
  const payload = {
    code: form.code.value.trim().toUpperCase(),
    description: form.description.value.trim(),
    discount_type: form.discount_type.value,
    discount_value: Number(form.discount_value.value),
    min_order: Number(form.min_order.value || 0),
    daily_limit: Number(form.daily_limit.value || 10),
    auto_apply: form.auto_apply.checked,
    multiply_by_qty: form.multiply_by_qty.checked,
    is_active: form.is_active.checked,
  };

  try {
    if (state.editingVoucher && state.editingVoucher.id) {
      await apiFetch(`/api/admin/vouchers/${state.editingVoucher.id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      showToast("Voucher diperbarui!");
    } else {
      await apiFetch("/api/admin/vouchers", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      showToast("Voucher diskon berhasil dibuat!");
    }
    state.editingVoucher = null;
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleDeleteVoucher(voucherId) {
  if (!confirm("Hapus kode voucher ini?")) return;
  try {
    await apiFetch(`/api/admin/vouchers/${voucherId}`, { method: "DELETE" });
    showToast("Voucher dihapus");
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

function renderAdminVouchersTab() {
  const ev = state.editingVoucher;
  return `
    <div class="kasir-section-card admin-stagger-item" style="--stagger-i:0;">
      <div class="section-heading">
        <span>${ev ? `✏️ Edit Voucher: ${escapeHtml(ev.code)}` : "🎟️ Buat Kode Voucher Diskon"}</span>
        ${ev ? `<button type="button" class="btn-secondary" onclick="cancelEditVoucher()">Batal Edit</button>` : ""}
      </div>
      <form onsubmit="handleVoucherSave(event)">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">Kode Voucher *</label>
            <input type="text" name="code" class="form-input mono" style="text-transform:uppercase;" placeholder="HANINHEMAT" value="${escapeHtml(ev?.code || "")}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Batas Pemakaian / Hari *</label>
            <input type="number" name="daily_limit" min="1" class="form-input mono" value="${ev?.daily_limit ?? 10}" required />
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">Jenis Potongan</label>
            <select name="discount_type" class="form-select">
              <option value="fixed" ${!ev || ev.discount_type === "fixed" ? "selected" : ""}>Potongan Rupiah (Rp)</option>
              <option value="percent" ${ev?.discount_type === "percent" ? "selected" : ""}>Persentase (%)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Nominal Diskon (Rp / %)</label>
            <input type="number" name="discount_value" min="1" class="form-input mono" value="${ev?.discount_value ?? 3000}" required />
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">Minimal Belanja (Rp)</label>
            <input type="number" name="min_order" min="0" class="form-input mono" value="${ev?.min_order ?? 15000}" required />
          </div>
          <div class="form-group">
            <label class="form-label">Keterangan Promo</label>
            <input type="text" name="description" class="form-input" placeholder="Promo makan siang" value="${escapeHtml(ev?.description || "")}" />
          </div>
        </div>

        <div class="form-group" style="background:#F0F9FF; border:1px solid #BAE6FD; padding:10px 12px; border-radius:12px;">
          <label style="display:flex; align-items:flex-start; gap:8px; font-weight:700; font-size:13px; color:#0369A1; cursor:pointer;">
            <input type="checkbox" name="auto_apply" style="margin-top:3px;" ${ev?.auto_apply ? "checked" : ""} />
            <span>
              Terapkan Otomatis (Auto-Apply) ke Pelanggan
              <div style="font-size:11.5px; font-weight:500; color:#0C4A6E; margin-top:2px;">
                Otomatis ter-ceklis di checkout saat belanja memenuhi syarat & kuota harian masih tersedia (bisa digabung dengan voucher lain).
              </div>
            </span>
          </label>
        </div>

        <div class="form-group" style="background:#FFFBEB; border:1px solid #FDE68A; padding:10px 12px; border-radius:12px;">
          <label style="display:flex; align-items:flex-start; gap:8px; font-weight:700; font-size:13px; color:#92400E; cursor:pointer;">
            <input type="checkbox" name="multiply_by_qty" style="margin-top:3px;" ${ev?.multiply_by_qty ? "checked" : ""} />
            <span>
              Voucher Kelipatan Porsi
              <div style="font-size:11.5px; font-weight:500; color:#78350F; margin-top:2px;">
                Potongan dikali jumlah porsi yang dipesan (contoh: diskon Rp 1.000, beli 2 porsi = potongan Rp 2.000) dan memotong kuota harian sebanyak porsi tersebut. Hanya berlaku untuk jenis Potongan Rupiah.
              </div>
            </span>
          </label>
        </div>

        <div class="form-group" style="display:flex; align-items:center; gap:8px;">
          <input type="checkbox" id="voucherActiveCheck" name="is_active" ${ev ? (ev.is_active ? "checked" : "") : "checked"} />
          <label for="voucherActiveCheck" style="font-size:13px; font-weight:700;">Voucher Aktif Bisa Dipakai Pelanggan</label>
        </div>

        <button type="submit" class="btn-primary">${ev ? "Update Voucher" : "Simpan Voucher Baru"}</button>
      </form>
    </div>

    ${
      state.vouchersList.length === 0
        ? `<div class="kasir-section-card" style="text-align:center; color:var(--text-muted);">Belum ada kode voucher diskon.</div>`
        : state.vouchersList
            .map(
              (v, idx) => `
              <div class="kasir-voucher-ticket admin-stagger-item" style="--stagger-i:${Math.min(idx + 1, 10)};">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; flex-wrap:wrap; gap:6px;">
                  <div>
                    <span class="mono" style="font-size:15px; font-weight:800; color:var(--emerald-dark);">🎟️ ${escapeHtml(v.code)}</span>
                    <span class="badge ${v.is_active ? "badge-completed" : "badge-cancelled"}" style="margin-left:6px; transform:none;">
                      ${v.is_active ? "Aktif" : "Nonaktif"}
                    </span>
                    ${
                      v.auto_apply
                        ? `<span class="badge" style="transform:none; background:#E0F2FE; color:#0369A1; margin-left:4px;">⚡ Otomatis</span>`
                        : ""
                    }
                    ${
                      v.multiply_by_qty
                        ? `<span class="badge" style="transform:none; background:#FEF3C7; color:#92400E; margin-left:4px;">✖ Kelipatan Porsi</span>`
                        : ""
                    }
                    ${
                      v.owner_user_id
                        ? `<span class="badge" style="transform:none; background:#FDECE6; color:#C2410C; margin-left:4px;">🎁 Klaim Stamp</span>`
                        : ""
                    }
                  </div>
                  <span class="mono" style="font-size:12px; font-weight:800; color:var(--sambal-orange);">
                    Kuota: ${v.used_today} / ${v.daily_limit}
                  </span>
                </div>
                <div style="font-size:12.5px; color:var(--text-main); margin-bottom:8px;">
                  Diskon: <strong class="mono">${v.discount_type === "percent" ? `${v.discount_value}%` : formatRupiah(v.discount_value)}</strong>
                  • Min. Belanja: <strong class="mono">${formatRupiah(v.min_order)}</strong>
                  ${v.description ? `• ${escapeHtml(v.description)}` : ""}
                </div>
                <div style="display:flex; gap:6px; justify-content:flex-end;">
                  <button type="button" class="btn-secondary" onclick="startEditVoucher(${v.id})">Edit</button>
                  <button type="button" class="btn-danger-outline" onclick="handleDeleteVoucher(${v.id})">Hapus</button>
                </div>
              </div>
            `
            )
            .join("")
    }
  `;
}