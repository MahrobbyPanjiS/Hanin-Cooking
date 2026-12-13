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

function getStaffHistoryPeriodLabel() {
  const preset = state.staffHistoryRangePreset || "today";
  if (preset === "today") return "Hari Ini";
  if (preset === "week") return "7 Hari Terakhir (1 Minggu)";
  if (preset === "month") return "30 Hari Terakhir (1 Bulan)";
  if (preset === "custom") {
    const days = Math.max(1, Math.floor(Number(state.staffHistoryCustomDays) || 1));
    return `${days} Hari Terakhir`;
  }
  return "Semua Riwayat Tersimpan";
}

function renderStaffAllOrdersHistory() {
  const preset = state.staffHistoryRangePreset || "today";
  const customDays = Math.max(1, Math.floor(Number(state.staffHistoryCustomDays) || 1));
  const statusFilter = state.staffHistoryStatusFilter || "all";
  const searchQ = (state.staffHistorySearchQuery || "").trim().toLowerCase();

  const sortedAll = [...state.orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  const activeCount = sortedAll.filter((o) =>
    ["queued", "cooking", "delivering"].includes(o.order_status)
  ).length;
  const completedCount = sortedAll.filter((o) => o.order_status === "completed").length;
  const cancelledCount = sortedAll.filter((o) => o.order_status === "cancelled").length;
  const validOrders = sortedAll.filter((o) => o.order_status !== "cancelled");
  const totalPeriodRevenue = validOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  const paidPeriodRevenue = validOrders
    .filter((o) => o.payment_status === "paid")
    .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

  const filteredOrders = sortedAll.filter((ord) => {
    if (statusFilter === "active" && !["queued", "cooking", "delivering"].includes(ord.order_status)) {
      return false;
    }
    if (statusFilter === "completed" && ord.order_status !== "completed") {
      return false;
    }
    if (statusFilter === "cancelled" && ord.order_status !== "cancelled") {
      return false;
    }

    if (!searchQ) return true;
    const queueCode = `#${String(ord.queue_number).padStart(2, "0")}`;
    const itemsText = Array.isArray(ord.items)
      ? ord.items.map((it) => `${it.menu_name} ${it.item_notes || ""}`).join(" ")
      : "";
    const haystack = [
      queueCode,
      String(ord.queue_number),
      ord.customer_name,
      ord.customer_phone,
      ord.delivery_location,
      ord.voucher_code,
      ord.notes,
      itemsText,
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(searchQ);
  });

  const groupedOrders = groupOrdersByNewestDate(filteredOrders);
  const roleTitle = state.user && state.user.role === "admin" ? "Admin" : "Karyawan";

  return `
    <header class="store-header" style="padding-bottom: 16px;">
      <div class="header-top">
        <div>
          <h1 class="brand-title">History Semua Pesanan</h1>
          <p class="brand-subtitle">
            Mode ${roleTitle} (${escapeHtml(state.user ? state.user.name : "")}) • ${escapeHtml(getStaffHistoryPeriodLabel())}
          </p>
        </div>
        <button type="button" class="btn-secondary" style="padding: 6px 12px;" onclick="refreshRouteData()">
          ↻ Refresh
        </button>
      </div>

      <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:12px;">
        <button type="button" class="cat-chip ${preset === "today" ? "active" : ""}" onclick="setStaffHistoryRangePreset('today')">
          Hari Ini
        </button>
        <button type="button" class="cat-chip ${preset === "week" ? "active" : ""}" onclick="setStaffHistoryRangePreset('week')">
          Minggu (7 Hari)
        </button>
        <button type="button" class="cat-chip ${preset === "month" ? "active" : ""}" onclick="setStaffHistoryRangePreset('month')">
          Bulan (30 Hari)
        </button>
        <button type="button" class="cat-chip ${preset === "custom" ? "active" : ""}" onclick="setStaffHistoryRangePreset('custom')">
          ⚙️ Custom Hari
        </button>
        <button type="button" class="cat-chip ${preset === "all" ? "active" : ""}" onclick="setStaffHistoryRangePreset('all')">
          Semua
        </button>
      </div>

      ${
        preset === "custom"
          ? `
            <div style="margin-top:10px; padding:10px 12px; border-radius:12px; background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.18);">
              <div style="font-size:11.5px; font-weight:700; margin-bottom:6px; opacity:0.92;">
                Atur Rentang Hari ke Belakang (termasuk hari ini):
              </div>
              <div style="display:flex; gap:8px; align-items:center;">
                <input
                  id="staffHistoryCustomDaysInput"
                  type="number"
                  min="1"
                  max="3650"
                  class="form-input mono"
                  style="background:#FFFFFF; color:#0F241D; padding:8px 10px;"
                  value="${customDays}"
                  oninput="setStaffHistoryCustomDaysInput(this.value)"
                  onkeydown="if (event.key === 'Enter') { event.preventDefault(); applyStaffHistoryCustomDays(); }"
                  placeholder="Jumlah hari..."
                />
                <span style="font-size:12.5px; font-weight:700; white-space:nowrap;">Hari</span>
                <button
                  type="button"
                  class="btn-add"
                  style="white-space:nowrap; padding:9px 14px;"
                  onclick="applyStaffHistoryCustomDays()"
                >
                  Terapkan
                </button>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">
                ${[2, 3, 5, 14, 60, 90]
                  .map(
                    (d) => `
                    <button
                      type="button"
                      style="border:1px solid rgba(255,255,255,0.28); background:${customDays === d ? "#FFD77A" : "rgba(255,255,255,0.12)"}; color:${customDays === d ? "#0F241D" : "#FFFFFF"}; border-radius:999px; padding:3px 10px; font-size:11px; font-weight:700; cursor:pointer;"
                      onclick="applyStaffHistoryCustomDays(${d})"
                    >
                      ${d} Hari
                    </button>
                  `
                  )
                  .join("")}
              </div>
            </div>
          `
          : ""
      }
    </header>

    <main class="section-wrap">
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px;">
        <div class="card-box" style="margin-bottom:0; padding:12px;">
          <div style="font-size:11px; font-weight:700; color:var(--text-muted);">TOTAL PESANAN</div>
          <div class="mono" style="font-size:19px; font-weight:800; color:var(--emerald-dark); margin-top:2px;">
            ${validOrders.length} Order
          </div>
          <div style="font-size:11px; color:var(--text-muted); margin-top:3px;">
            ${activeCount} aktif • ${completedCount} selesai${cancelledCount > 0 ? ` • ${cancelledCount} batal` : ""}
          </div>
        </div>

        <div class="card-box" style="margin-bottom:0; padding:12px;">
          <div style="font-size:11px; font-weight:700; color:var(--text-muted);">NILAI TRANSAKSI</div>
          <div class="mono" style="font-size:17px; font-weight:800; color:var(--emerald-dark); margin-top:2px;">
            ${formatRupiah(totalPeriodRevenue)}
          </div>
          <div style="font-size:11px; color:var(--success); font-weight:700; margin-top:3px;">
            Lunas: ${formatRupiah(paidPeriodRevenue)}
          </div>
        </div>
      </div>

      <div style="margin-bottom:10px;">
        <input
          id="staffHistorySearchInput"
          type="search"
          class="search-box"
          placeholder="Cari nama pelanggan, #antrean, blok/alamat, menu..."
          value="${escapeHtml(state.staffHistorySearchQuery || "")}"
          oninput="setStaffHistorySearchQuery(this.value)"
        />
      </div>

      <div class="category-tabs" style="margin-bottom:12px;">
        <button type="button" class="cat-chip ${statusFilter === "all" ? "active" : ""}" onclick="setStaffHistoryStatusFilter('all')">
          Semua (${sortedAll.length})
        </button>
        <button type="button" class="cat-chip ${statusFilter === "active" ? "active" : ""}" onclick="setStaffHistoryStatusFilter('active')">
          Proses (${activeCount})
        </button>
        <button type="button" class="cat-chip ${statusFilter === "completed" ? "active" : ""}" onclick="setStaffHistoryStatusFilter('completed')">
          Selesai (${completedCount})
        </button>
        <button type="button" class="cat-chip ${statusFilter === "cancelled" ? "active" : ""}" onclick="setStaffHistoryStatusFilter('cancelled')">
          Batal (${cancelledCount})
        </button>
      </div>

      <div class="section-heading">
        <span>Daftar Pesanan (${escapeHtml(getStaffHistoryPeriodLabel())})</span>
        <span style="font-size:12px; color:var(--text-muted);">${filteredOrders.length} tampil</span>
      </div>

      ${
        filteredOrders.length === 0
          ? `
            <div class="card-box" style="text-align:center; padding: 28px 16px;">
              <div style="font-size: 32px; margin-bottom: 8px;">📋</div>
              <div style="font-weight: 700;">Tidak ada pesanan pada filter ini</div>
              <p style="font-size: 13px; color: var(--text-muted); margin: 6px 0 0;">
                Coba ubah rentang hari (Minggu / Bulan / Custom Hari) atau kata kunci pencarian.
              </p>
            </div>
          `
          : groupedOrders
              .map((grp) => {
                const dayValidTotal = grp.orders
                  .filter((o) => o.order_status !== "cancelled")
                  .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
                return `
                  <div class="date-divider">
                    <span>📅 ${escapeHtml(grp.label)}</span>
                    <span>${grp.orders.length} order • ${formatRupiah(dayValidTotal)}</span>
                  </div>
                  ${grp.orders
                    .map((ord) => {
                      const isOrderActive = ["queued", "cooking", "delivering"].includes(ord.order_status);
                      const cashChange = Math.max(0, Number(ord.cash_tendered || 0) - Number(ord.total_amount || 0));
                      const hasProof = Boolean(ord.payment_proof_file && String(ord.payment_proof_file).trim());
                      return `
                        <article class="card-box" style="${isOrderActive ? "border-left: 4px solid var(--sambal-orange);" : ""}">
                          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                              <span class="mono" style="font-weight:800; font-size:14px; color:var(--emerald-dark);">
                                Antrean #${String(ord.queue_number).padStart(2, "0")}
                              </span>
                              <span style="font-size:11.5px; color:var(--text-muted);">
• ${new Date(ord.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} WIB
                              </span>
                            </div>
                            <span class="badge badge-${ord.order_status}">${renderStatusLabel(ord.order_status)}</span>
                          </div>

                          <div style="font-size:13px; font-weight:700; color:var(--text-main); margin-bottom:3px;">
                            👤 ${escapeHtml(ord.customer_name)}
                            ${ord.customer_phone ? `<span class="mono" style="font-weight:500; font-size:12px; color:var(--text-muted);"> (${escapeHtml(ord.customer_phone)})</span>` : ""}
                          </div>

                          <div style="font-size:12.5px; color:var(--text-muted); margin-bottom:8px;">
                            ${ord.order_mode === "pickup" ? "🛍️ Ambil Sendiri" : "🛵 Antar"}: <strong style="color:var(--text-main);">${escapeHtml(ord.delivery_location)}</strong>
                          </div>

                          <div style="background:#FAF7F0; border-radius:10px; padding:8px 10px; font-size:12.5px; margin-bottom:8px;">
                            ${ord.items
                              .map(
                                (it) => `
                                <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:3px;">
                                  <span>
                                    <strong>${it.quantity}x</strong> ${escapeHtml(it.menu_name)}
                                    ${it.item_notes ? `<span style="color:var(--sambal-orange);">(${escapeHtml(it.item_notes)})</span>` : ""}
                                  </span>
                                  <span class="mono" style="white-space:nowrap;">${formatRupiah(it.unit_price * it.quantity)}</span>
                                </div>
                              `
                              )
                              .join("")}
                            ${
                              ord.discount_amount > 0
                                ? `<div style="display:flex; justify-content:space-between; color:var(--success); font-size:11.5px; margin-top:4px; padding-top:4px; border-top:1px dashed var(--border-subtle);">
                                    <span>Voucher (${escapeHtml(ord.voucher_code)})</span>
                                    <span class="mono">- ${formatRupiah(ord.discount_amount)}</span>
                                  </div>`
                                : ""
                            }
                          </div>

                          ${
                            ord.notes
                              ? `<div style="font-size:12px; color:var(--sambal-orange); margin-bottom:8px;">📝 Catatan: ${escapeHtml(ord.notes)}</div>`
                              : ""
                          }

                          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; border-top:1px solid var(--border-subtle); padding-top:9px;">
                            <div>
                              <div class="mono" style="font-weight:800; font-size:14px; color:var(--emerald-dark);">
                                ${formatRupiah(ord.total_amount)}
                              </div>
                              <div style="font-size:11.5px; color:${ord.payment_status === "paid" ? "var(--success)" : "var(--danger)"}; font-weight:700;">
                                ${ord.payment_method.toUpperCase()} • ${ord.payment_status === "paid" ? "Lunas" : "Belum Bayar"}
                                ${
                                  ord.payment_method === "cash" && Number(ord.cash_tendered) > 0
                                    ? ` (Tunai ${formatRupiah(ord.cash_tendered)}${cashChange > 0 ? `, Kembali ${formatRupiah(cashChange)}` : ""})`
                                    : ""
                                }
                              </div>
                            </div>

                            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                              ${
                                ord.payment_method === "qris" && hasProof
                                  ? `<button type="button" class="btn-secondary" style="padding:6px 10px; font-size:12px;" onclick="openPaymentProofPreview(${inlineJsString(ord.id)})">
                                      📸 Bukti QRIS
                                    </button>`
                                  : ""
                              }
                              ${
                                isOrderActive
                                  ? `<button type="button" class="btn-secondary" style="padding:6px 11px; font-size:12px;" onclick="navigateTo('dapur')">
                                      Proses di Dapur →
                                    </button>`
                                  : ""
                              }
                            </div>
                          </div>
                        </article>
                      `;
                    })
                    .join("")}
                `;
              })
              .join("")
      }
    </main>
  `;
}

function renderCustomerHistory() {
  const isInternalStaff =
    typeof isStaffOrAdminAccount === "function"
      ? isStaffOrAdminAccount()
      : Boolean(state.user && ["staff", "admin"].includes(state.user.role));

  if (isInternalStaff) {
    return renderStaffAllOrdersHistory();
  }

  const sortedOrders = [...state.orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const activeOrders = sortedOrders.filter((o) =>
    ["queued", "cooking", "delivering"].includes(o.order_status)
  );
  const pastOrders = sortedOrders.filter(
    (o) => !["queued", "cooking", "delivering"].includes(o.order_status)
  );
  const groupedPast = groupOrdersByNewestDate(pastOrders);
  const isUploadingProof = Boolean(state.isUploadingPaymentProof);

  return `
    ${renderNotifRequirementBanner()}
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
          const isQris = ord.payment_method === "qris";
          const isPaid = ord.payment_status === "paid";
          const hasProof = Boolean(ord.payment_proof_file && String(ord.payment_proof_file).trim());
          const safeOrderId = escapeHtml(ord.id).replace(/'/g, "&#39;");

          let proofBlobUrl = "";
          if (isQris && hasProof && typeof getCachedPaymentProofUrl === "function") {
            proofBlobUrl = getCachedPaymentProofUrl(ord.id, ord.payment_proof_file);
            if (!proofBlobUrl && typeof ensureOrderPaymentProofUrl === "function") {
              ensureOrderPaymentProofUrl(ord.id, ord.payment_proof_file);
            }
          }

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

              ${
                !isCustomerPushGranted()
                  ? `<button type="button" class="btn-add" style="width:100%; margin-bottom:10px; background:#FFD77A; color:#0F241D;" onclick="enableCustomerOrderNotifications([${inlineJsString(ord.id)}])">
                      🔔 Aktifkan Notif Status (Bunyi & Getar saat Dimasak / Diantar)
                    </button>`
                  : `<div style="font-size:11.5px; color:#8CF0C3; margin-bottom:8px;">
                      🔔 Notifikasi status aktif — HP akan bergetar & berbunyi tiap update dapur
                    </div>`
              }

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
                ${
                  ord.discount_amount > 0
                    ? `<div style="display:flex; justify-content:space-between; color:#8CF0C3; font-size:12px;">
                        <span>Diskon Voucher (${escapeHtml(ord.voucher_code)})</span>
                        <span class="mono">- ${formatRupiah(ord.discount_amount)}</span>
                      </div>`
                    : ""
                }
                <div style="display:flex; justify-content:space-between; font-weight:800; margin-top:8px; padding-top:6px; border-top:1px dashed rgba(255,255,255,0.2);">
                  <span>Total (${ord.payment_method.toUpperCase()} • ${isPaid ? "Lunas" : "Belum Bayar"})</span>
                  <span class="mono">${formatRupiah(ord.total_amount)}</span>
                </div>

                ${
                  isQris && !isPaid
                    ? `
                      <div style="margin-top:10px; padding:10px; border-radius:12px; background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.18);">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:8px;">
                          <span style="font-size:12px; font-weight:700;">📸 Bukti Pembayaran QRIS</span>
                          <span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; background:${
                            hasProof ? "rgba(140, 240, 195, 0.2)" : "rgba(255, 215, 122, 0.22)"
                          }; color:${hasProof ? "#8CF0C3" : "#FFD77A"};">
                            ${hasProof ? "Menunggu Cek Kasir" : "Belum Diunggah"}
                          </span>
                        </div>

                        ${
                          hasProof && proofBlobUrl
                            ? `<div style="margin-bottom:8px; border-radius:8px; overflow:hidden; background:rgba(0,0,0,0.25); text-align:center;">
                                <img src="${proofBlobUrl}" alt="Bukti QRIS" style="max-height:140px; width:auto; max-width:100%; display:block; margin:0 auto;" />
                              </div>`
                            : ""
                        }

                        <div style="display:flex; flex-direction:column; gap:7px;">
                          <button type="button" class="btn-add" style="width:100%;" onclick="openQrisForOrder(${inlineJsString(ord.id)})">
                            📱 Tampilkan QRIS & Detail Pembayaran
                          </button>
                          <label
                            style="display:flex; align-items:center; justify-content:center; gap:6px; width:100%; padding:9px 12px; border-radius:10px; background:${
                              hasProof ? "rgba(255,255,255,0.14)" : "#FFD77A"
                            }; color:${hasProof ? "#FFFFFF" : "#0F241D"}; font-size:12.5px; font-weight:800; cursor:${
                              isUploadingProof ? "wait" : "pointer"
                            };"
                          >
                            <span>${
                              isUploadingProof
                                ? "⏳ Mengunggah Bukti..."
                                : hasProof
                                ? "🔄 Ganti Bukti Pembayaran"
                                : "📤 Upload Bukti Pembayaran"
                            }</span>
                            <input
                              type="file"
                              accept="image/*"
                              style="display:none;"
                              ${isUploadingProof ? "disabled" : ""}
                              onchange="handleQrisProofFileChange(event, '${safeOrderId}')"
                            />
                          </label>
                        </div>
                      </div>
                    `
                    : isQris && isPaid && hasProof
                    ? `<button type="button" class="btn-secondary" style="width:100%; margin-top:10px; padding:8px; font-size:12px;" onclick="openPaymentProofPreview(${inlineJsString(ord.id)})">
                        📸 Lihat Bukti Pembayaran QRIS
                      </button>`
                    : ""
                }
              </div>
            </section>
          `;
        })
        .join("")}

      <div class="section-heading">
        <span>Riwayat Sebelumnya (Urut Terbaru)</span>
        <span style="font-size:12px; color:var(--text-muted);">${pastOrders.length} transaksi</span>
      </div>

      ${
        sortedOrders.length === 0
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
          : groupedPast
              .map(
                (grp) => `
                <div class="date-divider">
                  <span>📅 ${escapeHtml(grp.label)}</span>
                  <span>${grp.orders.length} order</span>
                </div>
                ${grp.orders
                  .map((ord) => {
                    const hasProof = Boolean(ord.payment_proof_file && String(ord.payment_proof_file).trim());
                    return `
                    <article class="card-box">
                      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                        <span class="mono" style="font-weight:700; font-size:13px;">Antrean #${String(ord.queue_number).padStart(2, "0")}</span>
                        <span class="badge badge-${ord.order_status}">${renderStatusLabel(ord.order_status)}</span>
                      </div>
                      <div style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">
                        ${new Date(ord.created_at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} WIB • ${escapeHtml(ord.delivery_location)}
                      </div>
                      <div style="font-size:13px; margin-bottom:10px;">
                        ${ord.items
                          .map(
                            (it) =>
                              `${it.quantity}x ${escapeHtml(it.menu_name)}${
                                it.item_notes ? ` <span style="color:var(--sambal-orange); font-size:12px;">(${escapeHtml(it.item_notes)})</span>` : ""
                              }`
                          )
                          .join(", ")}
                      </div>
                      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; border-top:1px solid var(--border-subtle); padding-top:10px;">
                        <span class="mono" style="font-weight:700;">${formatRupiah(ord.total_amount)}</span>
                        <div style="display:flex; align-items:center; gap:6px;">
                          ${
                            ord.payment_method === "qris" && hasProof
                              ? `<button type="button" class="btn-secondary" style="padding:6px 10px; font-size:12px;" onclick="openPaymentProofPreview(${inlineJsString(ord.id)})">
                                  📸 Bukti QRIS
                                </button>`
                              : ""
                          }
                          <button type="button" class="btn-secondary" onclick="reorderFromHistory(${inlineJsString(ord.id)})">
                            ↻ Pesan Lagi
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
    </main>
  `;
}