/* Modul ini menangani manajemen orderan, bukti QRIS, pelanggan, karyawan, dan dashboard admin. */

async function handleDeleteSingleOrder(orderId, queueNum) {
  if (!confirm(`Hapus permanen data orderan #${String(queueNum).padStart(2, "0")} dari database?`)) return;
  try {
    await apiFetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, { method: "DELETE" });
    if (state.seenAdminOrderIds) state.seenAdminOrderIds.delete(orderId);
    if (state.adminOrderStatuses) delete state.adminOrderStatuses[orderId];
    showToast("Data orderan dihapus");
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleDeleteAllOrders() {
  if (!confirm("⚠️ PERINGATAN: Hapus SEMUA data orderan dari database secara permanen?")) return;
  try {
    await apiFetch("/api/admin/orders", { method: "DELETE" });
    state.seenAdminOrderIds = new Set();
    state.adminOrderStatuses = {};
    state.adminOrdersInitialized = false;
    showToast("Seluruh data orderan berhasil dikosongkan");
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleAdminUpdateCustomer(event, customerId) {
  event.preventDefault();
  const form = event.target;
  try {
    await apiFetch(`/api/admin/customers/${encodeURIComponent(customerId)}`, {
      method: "PUT",
      body: JSON.stringify({
        name: form.name.value,
        phone: form.phone.value,
        default_address: form.default_address.value,
        stamps: Number(form.stamps.value || 0),
        pin: form.new_pin.value || null,
      }),
    });
    state.editingCustomerId = null;
    showToast("Data pelanggan diperbarui!");
    await fetchAdminData();
    render();
  } catch (err) {
    showToast(err.message);
  }
}

async function handleAdminDeleteCustomer(customerId, customerName) {
  if (!confirm(`Hapus permanen akun pelanggan "${customerName}"?`)) return;
  try {
    await apiFetch(`/api/admin/customers/${encodeURIComponent(customerId)}`, {
      method: "DELETE",
    });
    if (state.selectedCustomerId === customerId) state.selectedCustomerId = null;
    showToast("Akun pelanggan dihapus");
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

/* ==================== ANIMASI ANGKA KEUANGAN MEJA KASIR ==================== */

function runAdminFinanceRollAnimation() {
  if (state.route !== "admin" || !state.finance) return;
  const targets = {
    gross_revenue: Number(state.finance.gross_revenue || 0),
    total_cost: Number(state.finance.total_cost || 0),
    net_profit: Number(state.finance.net_profit || 0),
  };

  if (!state.financeDisplay) {
    state.financeDisplay = { gross_revenue: 0, total_cost: 0, net_profit: 0, initialized: false };
  }

  const prev = {
    gross_revenue: state.financeDisplay.initialized ? Number(state.financeDisplay.gross_revenue || 0) : 0,
    total_cost: state.financeDisplay.initialized ? Number(state.financeDisplay.total_cost || 0) : 0,
    net_profit: state.financeDisplay.initialized ? Number(state.financeDisplay.net_profit || 0) : 0,
  };

  const hasChanged =
    !state.financeDisplay.initialized ||
    prev.gross_revenue !== targets.gross_revenue ||
    prev.total_cost !== targets.total_cost ||
    prev.net_profit !== targets.net_profit;

  state.financeDisplay.initialized = true;
  if (!hasChanged) return;

  const keys = ["gross_revenue", "total_cost", "net_profit"];
  keys.forEach((key) => {
    if (prev[key] !== targets[key]) {
      const cardEl = document.querySelector(`[data-finance-card="${key}"]`);
      if (cardEl) {
        cardEl.classList.remove("is-updated");
        void cardEl.offsetWidth;
        cardEl.classList.add("is-updated");
      }
    }
  });

  const durationMs = 520;
  const startTime = performance.now();

  function step(now) {
    const progress = Math.min(1, (now - startTime) / durationMs);
    const eased = 1 - Math.pow(1 - progress, 3);

    keys.forEach((key) => {
      const currentVal = Math.round(prev[key] + (targets[key] - prev[key]) * eased);
      state.financeDisplay[key] = currentVal;
      const el = document.querySelector(`[data-finance-val="${key}"]`);
      if (el) {
        el.textContent = formatRupiah(currentVal);
      }
    });

    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      keys.forEach((key) => {
        state.financeDisplay[key] = targets[key];
      });
    }
  }

  requestAnimationFrame(step);
}

/* ==================== RENDERING DAPUR & ADMIN ==================== */

function renderAdminOrdersTab() {
  const grouped = groupOrdersByNewestDate(state.orders);
  const isFirstBatch = !state.adminOrdersInitialized;
  const freshOrderIds = new Set();
  const stampedOrderIds = new Set();

  state.orders.forEach((ord) => {
    if (!ord || !ord.id) return;
    if (!isFirstBatch && !state.seenAdminOrderIds.has(ord.id)) {
      freshOrderIds.add(ord.id);
    }
    const prevStatus = state.adminOrderStatuses[ord.id];
    if (prevStatus && prevStatus !== ord.order_status) {
      stampedOrderIds.add(ord.id);
    }
    state.seenAdminOrderIds.add(ord.id);
    state.adminOrderStatuses[ord.id] = ord.order_status;
  });

  if (state.orders.length > 0) {
    state.adminOrdersInitialized = true;
  }

  let cardIndex = 0;

  return `
    <div class="kasir-section-card" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:11px 13px;">
      <div>
        <div style="font-size:13px; font-weight:800; color:var(--emerald-dark);">
          🧾 Rak Tiket Orderan (<span class="mono">${state.orders.length}</span>)
        </div>
        <div style="font-size:11.5px; color:var(--text-muted);">
          Urut transaksi terbaru • Tiket baru otomatis tercetak di atas
        </div>
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-secondary" onclick="refreshRouteData()">↻ Refresh</button>
        ${
          state.orders.length > 0
            ? `<button type="button" class="btn-danger-outline" onclick="handleDeleteAllOrders()">🗑️ Kosongkan</button>`
            : ""
        }
      </div>
    </div>

    ${
      state.orders.length === 0
        ? `<div class="kasir-section-card" style="text-align:center; padding:32px; color:var(--text-muted);">Belum ada tiket orderan di meja kasir.</div>`
        : grouped
            .map(
              (grp) => `
              <div class="date-divider">
                <span>📅 ${escapeHtml(grp.label)}</span>
                <span class="mono">${grp.orders.length} tiket</span>
              </div>
              ${grp.orders
                .map((ord) => {
                  const isNewTicket = freshOrderIds.has(ord.id);
                  const isStamped = stampedOrderIds.has(ord.id);
                  const staggerIdx = cardIndex++;
                  const timeStr = new Date(ord.created_at).toLocaleTimeString("id-ID", {
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  const cashChange =
                    ord.payment_method === "cash" && ord.cash_tendered > ord.total_amount
                      ? ord.cash_tendered - ord.total_amount
                      : 0;
                  const isQris = ord.payment_method === "qris";
                  const hasProof = Boolean(ord.payment_proof_file && String(ord.payment_proof_file).trim());
                  return `
                    <article
                      class="admin-order-card status-${ord.order_status} ${isNewTicket ? "is-new-ticket" : ""}"
                      style="--stagger-i:${Math.min(staggerIdx, 8)};"
                    >
                      <div class="admin-order-header">
                        <div>
                          <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                            <span class="ticket-queue-tag">#${String(ord.queue_number).padStart(2, "0")}</span>
                            ${isNewTicket ? `<span class="ticket-new-pill">BARU</span>` : ""}
                            <strong style="font-size:14.5px; color:var(--text-main);">${escapeHtml(ord.customer_name)}</strong>
                            ${ord.customer_phone ? `<span class="mono" style="font-size:11.5px; color:var(--text-muted);">${escapeHtml(ord.customer_phone)}</span>` : ""}
                          </div>
                          <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">
                            <span class="mono">${timeStr} WIB</span> • ${ord.order_mode === "delivery" ? "🛵" : "🛍️"} <strong>${escapeHtml(ord.delivery_location)}</strong>
                          </div>
                        </div>
                        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:5px;">
                          <span class="badge badge-${ord.order_status} ${isStamped ? "is-stamped" : ""}">${renderStatusLabel(ord.order_status)}</span>
                          <span class="badge" style="transform:none; background:${ord.payment_status === "paid" ? "#DCFCE7" : "#FEF3C7"}; color:${ord.payment_status === "paid" ? "#166534" : "#92400E"};">
                            ${ord.payment_method.toUpperCase()} • ${ord.payment_status === "paid" ? "LUNAS" : "UNPAID"}
                          </span>
                        </div>
                      </div>

                      <div class="admin-order-items">
                        ${ord.items
                          .map(
                            (i) => `
                            <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:3px;">
                              <span><strong class="mono">${i.quantity}x</strong> ${escapeHtml(i.menu_name)} ${i.item_notes ? `<em style="color:var(--sambal-orange);">(${escapeHtml(i.item_notes)})</em>` : ""}</span>
                              <span class="mono" style="font-weight:600;">${formatRupiah(i.unit_price * i.quantity)}</span>
                            </div>
                          `
                          )
                          .join("")}
                        ${
                          ord.discount_amount > 0
                            ? `<div style="display:flex; justify-content:space-between; color:var(--success); font-size:12px; margin-top:4px; font-weight:700;">
                                <span>🎟️ Voucher ${escapeHtml(ord.voucher_code)}</span>
                                <span class="mono">- ${formatRupiah(ord.discount_amount)}</span>
                              </div>`
                            : ""
                        }
                        ${
                          ord.payment_method === "cash" && ord.cash_tendered > 0
                            ? `<hr class="ticket-receipt-divider" />
                               <div class="mono" style="font-size:11.5px; color:var(--text-muted);">
                                 Tunai: ${formatRupiah(ord.cash_tendered)} • Kembalian: ${formatRupiah(cashChange)}
                               </div>`
                            : ""
                        }
                        ${
                          isQris
                            ? `<hr class="ticket-receipt-divider" />
                               <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                                 <span style="font-size:11.5px; font-weight:700; color:${
                                   ord.payment_status === "paid"
                                     ? "var(--success)"
                                     : hasProof
                                     ? "#B45309"
                                     : "var(--text-muted)"
                                 };">
                                   ${
                                     ord.payment_status === "paid"
                                       ? "✅ QRIS Terkonfirmasi Lunas"
                                       : hasProof
                                       ? "📸 Pelanggan sudah upload bukti QRIS"
                                       : "⏳ Belum ada bukti transfer QRIS"
                                   }
                                 </span>
                                 ${
                                   hasProof
                                     ? `<button
                                         type="button"
                                         class="btn-secondary"
                                         style="padding:4px 9px; font-size:11.5px; font-weight:700;"
                                         onclick="openPaymentProofPreview(${inlineJsString(ord.id)})"
                                       >
                                         📸 Bukti QRIS
                                       </button>`
                                     : ""
                                 }
                               </div>`
                            : ""
                        }
                      </div>

                      <div class="admin-order-footer">
                        <div>
                          <span style="font-size:11px; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Total Tagihan</span>
                          <div class="mono" style="font-weight:800; font-size:15.5px; color:var(--emerald-dark);">${formatRupiah(ord.total_amount)}</div>
                        </div>
                        <div style="display:flex; gap:6px; flex-wrap:wrap;">
                          ${
                            ord.order_status !== "completed" && ord.order_status !== "cancelled"
                              ? `<button type="button" class="btn-secondary" style="padding:6px 11px; color:var(--success); border-color:#86EFAC; background:#F0FDF4;" onclick="changeOrderStatus(${inlineJsString(ord.id)}, 'completed', 'paid')">✓ Cap Selesai</button>`
                              : ""
                          }
                          ${
                            ord.order_status !== "cancelled" && ord.order_status !== "completed"
                              ? `<button type="button" class="btn-secondary" style="padding:6px 11px;" onclick="changeOrderStatus(${inlineJsString(ord.id)}, 'cancelled')">Batalkan</button>`
                              : ""
                          }
                          <button type="button" class="btn-danger-outline" onclick="handleDeleteSingleOrder(${inlineJsString(ord.id)}, ${ord.queue_number})">
                            🗑️ Hapus
                          </button>
                        </div>
                      </div>
                    </article>
                  `;
                })
                .join("")}
            `
            )
            .join("")
    }
  `;
}

function renderAdminQrisStorageTab() {
  const proofs = Array.isArray(state.adminPaymentProofs) ? state.adminPaymentProofs : [];
  const summary = state.adminPaymentProofsSummary || {
    total_files: proofs.length,
    total_size_bytes: 0,
    orphan_count: 0,
  };
  const totalFiles = Number(summary.total_files ?? proofs.length);
  const totalBytes = Number(summary.total_size_bytes || 0);
  const orphanCount = Number(summary.orphan_count || 0);

  return `
    <div class="kasir-section-card admin-stagger-item" style="--stagger-i:0;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">
        <div>
          <div class="section-heading" style="margin-bottom:4px;">🖼️ Penyimpanan Bukti Bayar QRIS</div>
          <div style="font-size:12px; color:var(--text-muted);">
            Kelola file foto bukti transfer QRIS pelanggan di server untuk menjaga kapasitas disk tetap lega.
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button
            type="button"
            class="btn-secondary"
            ${state.isLoadingPaymentProofs ? "disabled" : ""}
            onclick="fetchAdminPaymentProofs().then(() => render()).catch((err) => showToast(err.message || 'Gagal memuat bukti pembayaran'));"
          >
            ${state.isLoadingPaymentProofs ? "Memuat..." : "↻ Muat Ulang"}
          </button>
          ${
            proofs.length > 0
              ? `<button
                  type="button"
                  class="btn-danger-outline"
                  ${state.isDeletingPaymentProofs ? "disabled" : ""}
                  onclick="removeAllAdminPaymentProofs()"
                >
                  ${state.isDeletingPaymentProofs ? "Menghapus..." : "🧹 Bersihkan Semua"}
                </button>`
              : ""
          }
        </div>
      </div>

      <div class="stat-grid" style="margin-top:12px;">
        <div class="stat-card">
          <div class="stat-label">Total File Bukti</div>
          <div class="stat-val mono">${totalFiles} file</div>
        </div>
        <div class="stat-card stat-cost">
          <div class="stat-label">Kapasitas Terpakai</div>
          <div class="stat-val mono">${formatFileSizeBytes(totalBytes)}</div>
        </div>
        <div class="stat-card stat-profit">
          <div class="stat-label">File Tanpa Order</div>
          <div class="stat-val mono">${orphanCount} file</div>
        </div>
      </div>
    </div>

    ${
      state.isLoadingPaymentProofs && proofs.length === 0
        ? `<div class="kasir-section-card" style="text-align:center; padding:28px; color:var(--text-muted);">Memuat daftar file bukti pembayaran QRIS...</div>`
        : proofs.length === 0
        ? `<div class="kasir-section-card" style="text-align:center; padding:28px; color:var(--text-muted);">Belum ada file bukti pembayaran QRIS yang tersimpan di server.</div>`
        : proofs
            .map((item, idx) => {
              const fileName = String(item.file_name || item.filename || "").trim();
              const orderId = String(item.order_id || "").trim();
              const queueNumber = item.queue_number ?? null;
              const shortCode = orderId ? getShortOrderCode(orderId) : "-";
              const customerName = String(item.customer_name || "").trim();
              const totalAmount = item.total_amount ?? null;
              const fileSize = Number(item.file_size_bytes ?? item.size_bytes ?? 0);
              const uploadedAt = item.uploaded_at || item.modified_at || "";
              const isOrphan = Boolean(item.is_orphan || !orderId);
              const dateLabel = uploadedAt
                ? new Date(uploadedAt).toLocaleString("id-ID", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "-";

              return `
                <article class="kasir-section-card admin-stagger-item" style="--stagger-i:${Math.min(idx + 1, 10)}; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                  <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                      ${
                        queueNumber !== null
                          ? `<span class="ticket-queue-tag">#${String(queueNumber).padStart(2, "0")}</span>`
                          : ""
                      }
                      <strong style="font-size:13.5px; color:var(--text-main);">
                        ${customerName ? escapeHtml(customerName) : isOrphan ? "File Yatim (Order Sudah Dihapus)" : `Order ${escapeHtml(shortCode)}`}
                      </strong>
                      ${
                        isOrphan
                          ? `<span class="badge badge-cancelled" style="transform:none; font-size:10px;">Orphan</span>`
                          : `<span class="badge ${item.payment_status === "paid" ? "badge-completed" : "badge-cooking"}" style="transform:none; font-size:10px;">${item.payment_status === "paid" ? "LUNAS" : "UNPAID"}</span>`
                      }
                    </div>
                    <div class="mono" style="font-size:11.5px; color:var(--text-muted); margin-top:4px; word-break:break-all;">
                      📄 ${escapeHtml(fileName || shortCode)} • ${formatFileSizeBytes(fileSize)}
                      ${totalAmount !== null ? `<span style="white-space:nowrap;"> • ${formatRupiah(totalAmount)}</span>` : ""}
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
                      Diunggah: ${escapeHtml(dateLabel)}
                    </div>
                  </div>

                  <div style="display:flex; gap:6px; flex-shrink:0;">
                    ${
                      orderId
                        ? `<button
                            type="button"
                            class="btn-secondary"
                            style="padding:6px 10px; font-size:12px;"
                            onclick="openPaymentProofPreview(${inlineJsString(orderId)})"
                          >
                            Lihat
                          </button>`
                        : ""
                    }
                    ${
                      orderId
                        ? `<button
                            type="button"
                            class="btn-danger-outline"
                            ${state.isDeletingPaymentProofs ? "disabled" : ""}
                            onclick="removeSingleAdminPaymentProof(${inlineJsString(orderId)})"
                          >
                            🗑️ Hapus
                          </button>`
                        : ""
                    }
                  </div>
                </article>
              `;
            })
            .join("")
    }
  `;
}

function renderAdminCustomersTab() {
  const q = state.customerSearchQuery.toLowerCase();
  const filtered = state.customersList.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      (c.default_address || "").toLowerCase().includes(q)
  );

  return `
    <div class="kasir-section-card admin-stagger-item" style="--stagger-i:0; padding:12px;">
      <div class="section-heading" style="margin-bottom:8px;">
        <span>👥 Buku Pelanggan (<span class="mono">${state.customersList.length}</span>)</span>
      </div>
      <input
        type="search"
        id="adminCustomerSearchInput"
        class="search-box"
        style="margin-bottom:0;"
        placeholder="Cari nama pelanggan, nomor HP, atau alamat blok..."
        value="${escapeHtml(state.customerSearchQuery)}"
        oninput="state.customerSearchQuery = this.value; render();"
      />
    </div>

    ${
      filtered.length === 0
        ? `<div class="kasir-section-card" style="text-align:center; color:var(--text-muted);">Belum ada data pelanggan yang cocok.</div>`
        : filtered
            .map((cust, idx) => {
              const isExpanded = state.selectedCustomerId === cust.id;
              const isEditing = state.editingCustomerId === cust.id;
              return `
                <article class="kasir-section-card admin-stagger-item" style="--stagger-i:${Math.min(idx + 1, 10)};">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                    <div>
                      <div style="font-weight:800; font-size:15px;">👤 ${escapeHtml(cust.name)}</div>
                      <div class="mono" style="font-size:12px; color:var(--text-muted);">📱 ${escapeHtml(cust.phone)}</div>
                      <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
                        📍 ${escapeHtml(cust.default_address || "Belum mengatur alamat default")}
                      </div>
                    </div>
                    <div style="text-align:right;">
                      <span class="badge" style="transform:none; background:#FEF3C7; color:#92400E;">🌿 ${cust.stamps} Stamp</span>
                      <div class="mono" style="font-size:12.5px; font-weight:800; color:var(--emerald-dark); margin-top:4px;">
                        ${formatRupiah(cust.total_spent)}
                      </div>
                      <div class="mono" style="font-size:11px; color:var(--text-muted);">${cust.completed_orders}/${cust.total_orders} order selesai</div>
                    </div>
                  </div>

                  <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; padding-top:10px; border-top:1px dashed var(--border-subtle);">
                    <button type="button" class="btn-secondary" onclick="toggleCustomerDetail(${inlineJsString(cust.id)})">
                      ${isExpanded ? "▲ Tutup Riwayat" : `📋 Riwayat Pesanan (${cust.orders.length})`}
                    </button>
                    <button type="button" class="btn-secondary" onclick="toggleEditCustomer(${inlineJsString(cust.id)})">
                      ✏️ Edit Data & Stamp
                    </button>
                    <button type="button" class="btn-danger-outline" onclick="handleAdminDeleteCustomer(${inlineJsString(cust.id)}, ${inlineJsString(cust.name)})">
                      🗑️ Hapus Akun
                    </button>
                  </div>

                  ${
                    isEditing
                      ? `
                        <form onsubmit="handleAdminUpdateCustomer(event, ${inlineJsString(cust.id)})" style="margin-top:12px; padding-top:12px; border-top:1px dashed var(--border-subtle);">
                          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                            <div class="form-group">
                              <label class="form-label">Nama Pelanggan</label>
                              <input type="text" name="name" class="form-input" value="${escapeHtml(cust.name)}" required />
                            </div>
                            <div class="form-group">
                              <label class="form-label">Nomor HP</label>
                              <input type="tel" name="phone" class="form-input mono" value="${escapeHtml(cust.phone)}" required />
                            </div>
                          </div>
                          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                            <div class="form-group">
                              <label class="form-label">Jumlah Stamp</label>
                              <input type="number" name="stamps" min="0" class="form-input mono" value="${cust.stamps}" required />
                            </div>
                            <div class="form-group">
                              <label class="form-label">Reset PIN Baru (Opsional)</label>
                              <input type="text" name="new_pin" maxlength="6" class="form-input mono" placeholder="Kosongkan jika tetap" />
                            </div>
                          </div>
                          <div class="form-group">
                            <label class="form-label">Alamat Default</label>
                            <input type="text" name="default_address" class="form-input" value="${escapeHtml(cust.default_address || "")}" />
                          </div>
                          <div style="display:flex; gap:8px;">
                            <button type="submit" class="btn-primary">Simpan Perubahan Pelanggan</button>
                            <button type="button" class="btn-secondary" onclick="toggleEditCustomer(null)">Batal</button>
                          </div>
                        </form>
                      `
                      : ""
                  }

                  ${
                    isExpanded
                      ? `
                        <div style="margin-top:12px; padding:10px; background:#FAF7F0; border-radius:12px; border:1px solid #EAE2D3;">
                          <div style="font-size:12px; font-weight:800; margin-bottom:6px; color:var(--emerald-dark);">
                            Daftar Riwayat Pesanan ${escapeHtml(cust.name)}:
                          </div>
                          ${
                            cust.orders.length === 0
                              ? `<div style="font-size:12px; color:var(--text-muted);">Belum pernah melakukan transaksi.</div>`
                              : cust.orders
                                  .map(
                                    (o) => `
                                    <div style="padding:7px 0; border-bottom:1px dashed var(--border-subtle); font-size:12px;">
                                      <div style="display:flex; justify-content:space-between; font-weight:700;">
                                        <span>#${String(o.queue_number).padStart(2, "0")} • ${new Date(o.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}</span>
                                        <span class="mono">${formatRupiah(o.total_amount)} (${renderStatusLabel(o.order_status)})</span>
                                      </div>
                                      <div style="color:var(--text-muted); margin-top:2px;">
                                        ${o.items.map((it) => `${it.quantity}x ${escapeHtml(it.menu_name)}`).join(", ")}
                                      </div>
                                    </div>
                                  `
                                  )
                                  .join("")
                          }
                        </div>
                      `
                      : ""
                  }
                </article>
              `;
            })
            .join("")
    }
  `;
}

function renderAdminStaffTab() {
  return `
    <div class="kasir-section-card admin-stagger-item" style="--stagger-i:0;">
      <div class="section-heading">👨‍🍳 Tambah Akun Karyawan Dapur</div>
      <form onsubmit="handleCreateStaff(event)">
        <div class="form-group">
          <label class="form-label">Nama Karyawan</label>
          <input type="text" name="name" class="form-input" placeholder="Contoh: Mbak Sari" required />
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <div class="form-group">
            <label class="form-label">Nomor HP</label>
            <input type="tel" name="phone" class="form-input mono" placeholder="08xxxxxxxxxx" required />
          </div>
          <div class="form-group">
            <label class="form-label">PIN Login</label>
            <input type="text" name="pin" maxlength="6" class="form-input mono" placeholder="6 digit" required />
          </div>
        </div>
        <button type="submit" class="btn-primary">+ Buat Akun Karyawan</button>
      </form>
    </div>

    ${state.staffList
      .map(
        (st, idx) => `
        <div class="kasir-section-card admin-stagger-item" style="--stagger-i:${Math.min(idx + 1, 10)}; display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <div>
            <div style="font-weight:800; display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
              <span>${st.role === "admin" ? "👑" : "👨‍🍳"} ${escapeHtml(st.name)}</span>
              <span class="badge ${st.role === "admin" ? "badge-completed" : "badge-cooking"}" style="transform:none;">${st.role}</span>
            </div>
            <div class="mono" style="font-size:12px; color:var(--text-muted); margin-top:3px;">📱 ${escapeHtml(st.phone)}</div>
          </div>
          ${
            st.role === "staff"
              ? `<button type="button" class="btn-danger-outline" onclick="handleDeleteStaff(${inlineJsString(st.id)})">🗑️ Hapus</button>`
              : `<span class="mono" style="font-size:11px; color:var(--text-muted); font-weight:700;">OWNER</span>`
          }
        </div>
      `
      )
      .join("")}
  `;
}

function renderAdminView() {
  if (!state.user || !state.user.session_token || state.user.role !== "admin") {
    return renderStaffLoginGate("Admin Owner");
  }

  const brandName = typeof getStoreDisplayName === "function" ? getStoreDisplayName() : "Hanin Cooking";
  const gross = Number(state.finance.gross_revenue || 0);
  const net = Number(state.finance.net_profit || 0);
  const marginPct = gross > 0 ? Math.max(0, Math.min(100, Math.round((net / gross) * 100))) : 0;

  const displayGross = state.financeDisplay && state.financeDisplay.initialized ? state.financeDisplay.gross_revenue : gross;
  const displayCost = state.financeDisplay && state.financeDisplay.initialized ? state.financeDisplay.total_cost : Number(state.finance.total_cost || 0);
  const displayNet = state.financeDisplay && state.financeDisplay.initialized ? state.financeDisplay.net_profit : net;

  const isTabSwitch = state.lastAdminRenderedTab !== state.adminTab;
  state.lastAdminRenderedTab = state.adminTab;

  return `
    ${renderNotifRequirementBanner()}
    <div class="staff-topbar">
      <div>
        <div class="kasir-brand-badge">
          <span class="kasir-live-dot" aria-hidden="true"></span>
          <span>MEJA KASIR OWNER</span>
        </div>
        <div class="kasir-title-main">👑 Management ${escapeHtml(brandName)}</div>
        <div class="kasir-subtitle">Kontrol Penuh Database, Operasional & Keuangan</div>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
        ${renderScreenWakeLockButton(true)}
        <button type="button" class="btn-secondary" style="padding:6px 10px;" onclick="handleLogout()">Keluar</button>
      </div>
    </div>

    <main class="section-wrap">
      <div class="kasir-ledger-board">
        <div class="kasir-ledger-head">
          <span>📒 Buku Kas Warung</span>
          <span class="mono">${state.finance.completed_orders || 0}/${state.finance.total_orders || 0} Order Selesai</span>
        </div>
        <div class="stat-grid">
          <div class="stat-card" data-finance-card="gross_revenue">
            <div class="stat-label">Omzet Selesai</div>
            <div class="stat-val" data-finance-val="gross_revenue">${formatRupiah(displayGross)}</div>
          </div>
          <div class="stat-card stat-cost" data-finance-card="total_cost">
            <div class="stat-label">Modal (HPP)</div>
            <div class="stat-val" data-finance-val="total_cost">${formatRupiah(displayCost)}</div>
          </div>
          <div class="stat-card stat-profit" data-finance-card="net_profit">
            <div class="stat-label">Profit Bersih</div>
            <div class="stat-val" data-finance-val="net_profit">${formatRupiah(displayNet)}</div>
          </div>
        </div>
        <div class="kasir-margin-bar-wrap">
          <div class="kasir-margin-meta">
            <span>Rasio Margin Keuntungan</span>
            <strong class="mono">${marginPct}%</strong>
          </div>
          <div class="kasir-margin-track">
            <div class="kasir-margin-fill" style="width:${marginPct}%;"></div>
          </div>
        </div>
      </div>

      <div class="admin-nav-tabs">
        <button type="button" class="cat-chip ${state.adminTab === "orders" ? "active" : ""}" onclick="setAdminTab('orders')">🧾 Semua Order (${state.orders.length})</button>
        <button type="button" class="cat-chip ${state.adminTab === "qris-storage" ? "active" : ""}" onclick="setAdminTab('qris-storage')">🖼️ Bukti QRIS (${state.adminPaymentProofs.length})</button>
        <button type="button" class="cat-chip ${state.adminTab === "menus" ? "active" : ""}" onclick="setAdminTab('menus')">🍛 Kelola Menu (${state.menus.length})</button>
        <button type="button" class="cat-chip ${state.adminTab === "vouchers" ? "active" : ""}" onclick="setAdminTab('vouchers')">🎟️ Voucher (${state.vouchersList.length})</button>
        <button type="button" class="cat-chip ${state.adminTab === "customers" ? "active" : ""}" onclick="setAdminTab('customers')">👥 Pelanggan (${state.customersList.length})</button>
        <button type="button" class="cat-chip ${state.adminTab === "staff" ? "active" : ""}" onclick="setAdminTab('staff')">👨‍🍳 Karyawan (${state.staffList.length})</button>
        <button type="button" class="cat-chip ${state.adminTab === "store" ? "active" : ""}" onclick="setAdminTab('store')">⚙️ Toko & Sistem</button>
      </div>

      <div class="admin-tab-panel ${isTabSwitch ? "animate-panel-enter" : ""}">
        ${
          state.adminTab === "orders"
            ? renderAdminOrdersTab()
            : state.adminTab === "qris-storage"
            ? renderAdminQrisStorageTab()
            : state.adminTab === "menus"
            ? renderAdminMenusTab()
            : state.adminTab === "vouchers"
            ? renderAdminVouchersTab()
            : state.adminTab === "customers"
            ? renderAdminCustomersTab()
            : state.adminTab === "store"
            ? renderAdminStoreAndSystemTab()
            : renderAdminStaffTab()
        }
      </div>
    </main>
  `;
}