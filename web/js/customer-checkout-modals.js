/* Modul ini merender modal varian menu, konfirmasi pesanan (checkout), dan pembayaran QRIS. */

function renderVariantPickerModal() {
  if (!state.variantModal) return "";
  const menu = state.menus.find((m) => m.id === Number(state.variantModal.menuId));
  if (!menu) return "";

  const groups = parseMenuVariants(menu);
  const meta = buildVariantSelectionMeta(menu, state.variantModal.selections);
  const unitPrice = Number(menu.price || 0) + Number(meta.extraPrice || 0);
  const qty = Math.max(1, Number(state.variantModal.quantity || 1));
  const lineTotal = unitPrice * qty;

  return `
    <div class="modal-backdrop" onclick="if(event.target === this) closeVariantModal()">
      <div class="bottom-sheet checkout-sheet" style="max-height:88vh;">
        <div class="checkout-hero-header" style="padding-bottom:14px;">
          <div class="checkout-sheet-handle" aria-hidden="true"></div>
          <div class="checkout-hero-row">
            <div>
              <div class="checkout-mode-chip">
                <span>🍽️ Pilih Varian Menu</span>
              </div>
              <div class="checkout-hero-title-wrap">
                <h2 class="checkout-hero-title" style="font-size:18px;">${escapeHtml(menu.name)}</h2>
              </div>
              <div class="mono" style="font-size:13px; color:#FFD77A; font-weight:700; margin-top:2px;">
                Harga dasar ${formatRupiah(menu.price)}
              </div>
            </div>
            <button type="button" class="checkout-close-btn" onclick="closeVariantModal()" aria-label="Tutup">✕</button>
          </div>
        </div>

        <div class="checkout-body">
          ${groups
            .map((group, gIdx) => {
              const chosenOptIdx = state.variantModal.selections[gIdx];
              return `
                <section class="checkout-section-card" style="margin-bottom:10px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <strong style="font-size:13.5px; color:var(--emerald-dark);">${escapeHtml(group.name)}</strong>
                    <span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; background:${
                      group.required ? "rgba(232, 93, 42, 0.12)" : "rgba(15, 36, 29, 0.08)"
                    }; color:${group.required ? "var(--terracotta)" : "var(--text-muted)"};">
                      ${group.required ? "Wajib pilih 1" : "Opsional"}
                    </span>
                  </div>
                  <div style="display:flex; flex-direction:column; gap:6px;">
                    ${group.options
                      .map((opt, oIdx) => {
                        const isSelected =
                          chosenOptIdx !== undefined && Number(chosenOptIdx) === oIdx;
                        const delta = Math.max(0, Number(opt.price_delta || 0));
                        return `
                          <button
                            type="button"
                            onclick="selectVariantOption(${gIdx}, ${oIdx})"
                            style="display:flex; justify-content:space-between; align-items:center; width:100%; text-align:left; padding:10px 12px; border-radius:11px; border:1.5px solid ${
                              isSelected ? "var(--emerald)" : "var(--border)"
                            }; background:${
                              isSelected ? "var(--emerald-soft)" : "#FFFFFF"
                            }; cursor:pointer; transition:all 0.15s ease;"
                          >
                            <span style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:${
                              isSelected ? "700" : "500"
                            }; color:var(--text-main);">
                              <span style="display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; border-radius:999px; border:1.5px solid ${
                                isSelected ? "var(--emerald)" : "#CBD5E1"
                              }; background:${isSelected ? "var(--emerald)" : "#FFF"}; color:#FFF; font-size:11px;">
                                ${isSelected ? "✓" : ""}
                              </span>
                              <span>${escapeHtml(opt.label)}</span>
                            </span>
                            <span class="mono" style="font-size:12px; font-weight:700; color:${
                              delta > 0 ? "var(--emerald-dark)" : "var(--text-muted)"
                            };">
                              ${delta > 0 ? `+ ${formatRupiah(delta)}` : "Gratis"}
                            </span>
                          </button>
                        `;
                      })
                      .join("")}
                  </div>
                </section>
              `;
            })
            .join("")}

          <section class="checkout-section-card" style="margin-bottom:0;">
            <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
              <span>Catatan Khusus Porsi Ini</span>
              <span style="font-size:11px; font-weight:600; color:var(--text-muted);">Opsional</span>
            </label>
            <input
              type="text"
              class="form-input"
              value="${escapeHtml(state.variantModal.itemNotes || "")}"
              oninput="if(state.variantModal) state.variantModal.itemNotes = this.value"
              placeholder="Contoh: Sambal dipisah, tanpa timun"
            />
          </section>
        </div>

        <div class="checkout-submit-bar" style="display:flex; align-items:center; gap:10px;">
          <div class="stepper" style="flex-shrink:0;">
            <button type="button" class="stepper-btn" onclick="adjustVariantModalQty(-1)">−</button>
            <span class="stepper-qty">${qty}</span>
            <button type="button" class="stepper-btn" onclick="adjustVariantModalQty(1)">+</button>
          </div>
          <button
            type="button"
            class="btn-primary checkout-submit-btn"
            style="flex:1;"
            onclick="confirmVariantModal()"
          >
            <span>${state.variantModal.existingCartKey ? "Simpan Varian" : "Tambah ke Keranjang"}</span>
            <span class="checkout-submit-total-pill">${formatRupiah(lineTotal)}</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderCheckoutModal() {
  if (!state.checkoutOpen) return "";
  const entries = getCartEntries();
  const { count, subtotal, total, voucherBreakdown } = getCartTotals();
  const brandName = typeof getStoreDisplayName === "function" ? getStoreDisplayName() : "Hanin Cooking";
  const isDelivery = state.orderMode === "delivery";

  const suggestedCashNotes = [total, 20000, 50000, 100000].filter(
    (val, idx, arr) => val >= total && arr.indexOf(val) === idx
  );
  const activeCashAmount =
    state.checkoutCashMode === "exact" ? total : Number(state.checkoutCashAmount || 0);
  const cashChange = Math.max(0, activeCashAmount - total);

  return `
    <div class="modal-backdrop" onclick="if(event.target === this) closeCheckout()">
      <div class="bottom-sheet checkout-sheet">
        <div class="checkout-hero-header">
          <div class="checkout-sheet-handle" aria-hidden="true"></div>
          <div class="checkout-hero-leaf" aria-hidden="true">
            <svg viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M106 14C78 16 56 33 48 56C36 58 23 68 18 85C34 88 47 84 55 74C71 82 95 75 110 51C117 40 117 25 106 14Z" fill="#FFD77A"/>
              <path d="M22 83C47 65 75 45 104 16" stroke="#FFFDF9" stroke-width="2.5" stroke-linecap="round"/>
            </svg>
          </div>
          <div class="checkout-hero-row">
            <div>
              <div class="checkout-mode-chip">
                <span>${isDelivery ? "🛵 Antar ke Alamat" : "🛍️ Ambil Sendiri"}</span>
                <span>•</span>
                <span>${escapeHtml(brandName)}</span>
              </div>
              <div class="checkout-hero-title-wrap">
                <h2 class="checkout-hero-title">Konfirmasi Pesanan</h2>
                <span class="checkout-count-pill">${count} item</span>
              </div>
            </div>
            <button type="button" class="checkout-close-btn" onclick="closeCheckout()" aria-label="Tutup">✕</button>
          </div>
        </div>

        <form onsubmit="handleCheckoutSubmit(event)">
          <div class="checkout-body">
            <!-- Kitchen Ticket / Rincian Menu -->
            <section class="checkout-ticket" aria-label="Rincian Pesanan">
              <div class="checkout-ticket-head">
                <span>🧾 Rincian Menu</span>
                <span style="font-size:11px; font-weight:600; color:var(--text-muted); text-transform:none; letter-spacing:0;">Ubah porsi langsung</span>
              </div>

              ${entries
                .map((e) => {
                  const cartKey = e.cart_key || String(e.menu.id);
                  const unitPrice = getCartEntryUnitPrice(e);
                  const safeKeyAttr = escapeHtml(cartKey).replace(/'/g, "&#39;");
                  return `
                  <div class="ticket-item-row">
                    <div style="flex:1; min-width:0;">
                      <div class="ticket-item-title">
                        <span class="ticket-qty-chip">${e.quantity}x</span>
                        <span>${escapeHtml(e.menu.name)}</span>
                      </div>
                      ${
                        e.variant_summary
                          ? `<div style="font-size:11.5px; font-weight:700; color:var(--emerald); margin-top:2px;">🍽️ ${escapeHtml(e.variant_summary)}</div>`
                          : ""
                      }
                      <div class="mono" style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
                        ${formatRupiah(unitPrice)} / porsi
                      </div>
                      ${e.item_notes ? `<div class="ticket-item-note">📝 ${escapeHtml(e.item_notes)}</div>` : ""}
                    </div>
                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:5px;">
                      <div class="stepper compact">
                        <button type="button" class="stepper-btn" onclick="updateCartItemQty('${safeKeyAttr}', -1)">−</button>
                        <span class="stepper-qty">${e.quantity}</span>
                        <button type="button" class="stepper-btn" onclick="updateCartItemQty('${safeKeyAttr}', 1)">+</button>
                      </div>
                      <span class="mono" style="font-weight:800; font-size:12.5px; color:var(--emerald-dark);">${formatRupiah(unitPrice * e.quantity)}</span>
                    </div>
                  </div>
                `;
                })
                .join("")}

              <div class="ticket-perforation" aria-hidden="true">
                <div class="ticket-perforation-line"></div>
              </div>

              <div style="display:flex; justify-content:space-between; font-size:12.5px; color:var(--text-muted); font-weight:600;">
                <span>Subtotal (${count} porsi)</span>
                <span class="mono">${formatRupiah(subtotal)}</span>
              </div>

              ${
                voucherBreakdown.length > 0
                  ? voucherBreakdown
                      .map(
                        (vb) => `<div class="ticket-voucher-row">
                          <span>🎟️ ${escapeHtml(vb.code)}${vb.multiply_by_qty && Number(vb.units) > 1 ? ` × ${vb.units} porsi` : ""}</span>
                          <span class="mono">- ${formatRupiah(vb.discount_amount)}</span>
                        </div>`
                      )
                      .join("")
                  : ""
              }

              <div class="ticket-total-box">
                <span class="ticket-total-label">Total Bayar</span>
                <span class="ticket-total-amount">${formatRupiah(total)}</span>
              </div>
            </section>

            <!-- Langkah 1: Detail Penerima & Lokasi -->
            <section class="checkout-section-card">
              <div class="checkout-section-head">
                <span class="checkout-step-num">1</span>
                <h3 class="checkout-section-title">
                  ${isDelivery ? "Detail Penerima & Alamat" : "Detail Pemesan & Jam Ambil"}
                </h3>
              </div>

              <div class="form-group">
                <label class="form-label">Nama Pemesan *</label>
                <div class="input-icon-wrap">
                  <span class="input-leading-icon" aria-hidden="true">👤</span>
                  <input
                    type="text"
                    class="form-input has-leading-icon"
                    value="${escapeHtml(state.checkoutName)}"
                    oninput="state.checkoutName = this.value"
                    placeholder="Masukkan nama kamu"
                    required
                  />
                </div>
              </div>

              ${
                isDelivery
                  ? `
                    <div class="form-group">
                      <label class="form-label">Alamat Pengantaran *</label>
                      <div class="input-icon-wrap">
                        <span class="input-leading-icon" aria-hidden="true">📍</span>
                        <input
                          type="text"
                          class="form-input has-leading-icon"
                          value="${escapeHtml(state.checkoutAddress)}"
                          oninput="setCheckoutAddress(this.value)"
                          placeholder="Contoh: Blok G12 No 13"
                          required
                        />
                      </div>
                    </div>
                  `
                  : `
                    <div class="form-group">
                      <label class="form-label">Keterangan Jam Ambil *</label>
                      <div class="input-icon-wrap">
                        <span class="input-leading-icon" aria-hidden="true">⏰</span>
                        <input
                          type="text"
                          class="form-input has-leading-icon"
                          value="${escapeHtml(state.checkoutPickupNote)}"
                          oninput="state.checkoutPickupNote = this.value"
                          placeholder="Contoh: Ambil jam 12.00 siang"
                          required
                        />
                      </div>
                    </div>
                  `
              }

              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
                  <span>Nomor WhatsApp</span>
                  <span style="font-size:11px; font-weight:600; color:var(--text-muted);">Opsional • untuk info kurir</span>
                </label>
                <div class="input-icon-wrap">
                  <span class="input-leading-icon" aria-hidden="true">📱</span>
                  <input
                    type="tel"
                    class="form-input has-leading-icon"
                    value="${escapeHtml(state.checkoutPhone)}"
                    oninput="state.checkoutPhone = this.value"
                    placeholder="08xxxxxxxxxx"
                  />
                </div>
              </div>
            </section>

            <!-- Langkah 2: Metode Pembayaran & Catatan -->
            <section class="checkout-section-card">
              <div class="checkout-section-head">
                <span class="checkout-step-num">2</span>
                <h3 class="checkout-section-title">Metode Pembayaran & Catatan</h3>
              </div>

              <div class="pay-method-grid" role="radiogroup" aria-label="Pilih metode pembayaran">
                <button
                  type="button"
                  class="pay-method-card ${state.checkoutPaymentMethod === "cash" ? "active" : ""}"
                  aria-pressed="${state.checkoutPaymentMethod === "cash" ? "true" : "false"}"
                  onclick="setCheckoutPaymentMethod('cash')"
                >
                  <div class="pay-method-top">
                    <span class="pay-method-emoji">💵</span>
                    <span class="pay-method-check">✓</span>
                  </div>
                  <div class="pay-method-name">Tunai / Cash</div>
                  <div class="pay-method-sub">Bayar saat pesanan tiba</div>
                </button>

                <button
                  type="button"
                  class="pay-method-card ${state.checkoutPaymentMethod === "qris" ? "active" : ""}"
                  aria-pressed="${state.checkoutPaymentMethod === "qris" ? "true" : "false"}"
                  onclick="setCheckoutPaymentMethod('qris')"
                >
                  <div class="pay-method-top">
                    <span class="pay-method-emoji">📱</span>
                    <span class="pay-method-check">✓</span>
                  </div>
                  <div class="pay-method-name">QRIS</div>
                  <div class="pay-method-sub">Scan, bayar & kirim bukti</div>
                </button>
              </div>

              ${
                state.checkoutPaymentMethod === "cash"
                  ? `
                    <div class="checkout-cash-box">
                      <label class="form-label" style="margin-bottom:8px;">Nominal Uang Tunai yang Dibayarkan</label>
                      <div class="cash-quick-row">
                        <button
                          type="button"
                          data-cash-val="${total}"
                          class="cash-pill-btn ${state.checkoutCashMode === "exact" ? "active" : ""}"
                          onclick="setCheckoutCashExact()"
                        >
                          Uang Pas (${formatRupiah(total)})
                        </button>
                        ${suggestedCashNotes
                          .filter((n) => n > total)
                          .map(
                            (n) => `
                            <button
                              type="button"
                              data-cash-val="${n}"
                              class="cash-pill-btn ${state.checkoutCashMode === "custom" && Number(state.checkoutCashAmount) === n ? "active" : ""}"
                              onclick="setCheckoutCashCustom(${n}, true)"
                            >
                              ${formatRupiah(n)}
                            </button>
                          `
                          )
                          .join("")}
                      </div>
                      <input
                        type="number"
                        class="form-input mono"
                        min="${total}"
                        step="500"
                        value="${state.checkoutCashMode === "exact" ? total : state.checkoutCashAmount || ""}"
                        oninput="setCheckoutCashCustom(this.value, false)"
                        placeholder="Atau ketik nominal uang (Rp)..."
                        required
                      />
                      <div class="checkout-change-strip">
                        <span style="color:var(--text-muted);">Estimasi Kembalian</span>
                        <span id="checkoutCashChangeValue" class="mono" style="font-size:13.5px; color:${activeCashAmount >= total ? "var(--success)" : "var(--danger)"};">
                          ${activeCashAmount >= total ? formatRupiah(cashChange) : "Nominal kurang"}
                        </span>
                      </div>
                    </div>
                  `
                  : `
                    <div style="background:var(--emerald-soft); border:1px solid rgba(22, 101, 52, 0.18); border-radius:12px; padding:11px 12px; margin-bottom:12px; font-size:12.5px; color:var(--emerald-dark); line-height:1.45;">
                      📱 Setelah klik <strong>Kirim Pesanan Sekarang</strong>, kode <strong>QRIS ${escapeHtml(brandName)}</strong> langsung muncul beserta tombol untuk <strong>unggah bukti pembayaran</strong>.
                    </div>
                  `
              }

              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
                  <span>Catatan Tambahan</span>
                  <span style="font-size:11px; font-weight:600; color:var(--text-muted);">Opsional</span>
                </label>
                <div class="input-icon-wrap">
                  <span class="input-leading-icon" aria-hidden="true">📝</span>
                  <input
                    type="text"
                    class="form-input has-leading-icon"
                    value="${escapeHtml(state.checkoutNotes)}"
                    oninput="state.checkoutNotes = this.value"
                    placeholder="Contoh: Sendok plastik 2, titip di meja depan"
                  />
                </div>
              </div>
            </section>
          </div>

          <div class="checkout-submit-bar">
            <button type="submit" class="btn-primary checkout-submit-btn">
              <span>Kirim Pesanan Sekarang</span>
              <span class="checkout-submit-total-pill">${formatRupiah(total)} →</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function renderQrisPopupModal() {
  return renderQrisPaymentModal(state.qrisModalOrder);
}

function renderQrisPaymentModal(order) {
  const ord = order || state.qrisModalOrder;
  if (!ord) return "";
  const qrisImg = state.store.qris_image_url;
  const brandName = typeof getStoreDisplayName === "function" ? getStoreDisplayName() : "Hanin Cooking";
  const hasProof = Boolean(ord.payment_proof_file && String(ord.payment_proof_file).trim());
  const isPaid = ord.payment_status === "paid";
  const isUploadingProof =
    state.uploadingProofOrderId === ord.id || Boolean(state.isUploadingPaymentProof);
  const safeOrderId = inlineJsString(ord.id);
  const isDragOver = state.qrisProofDragOver === ord.id;

  let proofBlobUrl = "";
  if (hasProof && typeof getCachedPaymentProofUrl === "function") {
    proofBlobUrl = getCachedPaymentProofUrl(ord.id, ord.payment_proof_file);
    if (!proofBlobUrl && typeof ensureOrderPaymentProofUrl === "function") {
      ensureOrderPaymentProofUrl(ord.id, ord.payment_proof_file);
    }
  }

  return `
    <div class="modal-backdrop center-align" onclick="if(event.target === this) closeQrisModal()">
      <div class="center-modal-card" style="max-height:90vh; overflow-y:auto;">
        <div class="sheet-header">
          <h2 class="sheet-title">Pembayaran QRIS</h2>
          <button type="button" class="close-btn" onclick="closeQrisModal()">✕</button>
        </div>

        <div style="text-align:center;">
          <span class="queue-badge" style="font-size:15px;">Antrean #${String(ord.queue_number).padStart(2, "0")}</span>
          <div style="font-size:13px; color:var(--text-muted); margin-top:6px;">Total yang harus dibayar</div>
          <div class="mono" style="font-size:22px; font-weight:800; color:var(--emerald-dark); margin:2px 0 8px;">
            ${formatRupiah(ord.total_amount)}
          </div>
        </div>

        <div class="qris-image-frame">
          ${
            qrisImg
              ? `<img src="${escapeHtml(qrisImg)}" alt="QRIS ${escapeHtml(brandName)}" />`
              : `<div style="padding:24px 12px; color:var(--text-muted); font-size:13px;">Gambar QRIS belum diunggah oleh Admin. Silakan konfirmasi ke kasir.</div>`
          }
        </div>

        ${
          qrisImg
            ? `<button type="button" class="btn-secondary" style="width:100%; padding:10px; margin-bottom:10px;" onclick="downloadQrisImage()">⬇️ Unduh Gambar QRIS</button>`
            : ""
        }

        <!-- Bagian Bukti Pembayaran QRIS -->
        <div style="background:#F8FAFC; border:1px solid var(--border); border-radius:14px; padding:12px; margin-bottom:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
            <strong style="font-size:13px; color:var(--emerald-dark);">📸 Bukti Pembayaran QRIS</strong>
            <span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; background:${
              isPaid
                ? "rgba(22, 163, 74, 0.14)"
                : hasProof
                ? "rgba(217, 119, 6, 0.14)"
                : "rgba(220, 38, 38, 0.12)"
            }; color:${isPaid ? "#15803D" : hasProof ? "#B45309" : "#B91C1C"};">
              ${isPaid ? "Lunas Terkonfirmasi" : hasProof ? "Menunggu Cek Kasir" : "Belum Diunggah"}
            </span>
          </div>

          ${
            isPaid
              ? `<div style="font-size:12px; color:#15803D; line-height:1.4; margin-bottom:8px;">
                  ✅ Pembayaran telah diverifikasi${
                    ord.payment_confirmed_by ? ` oleh <strong>${escapeHtml(ord.payment_confirmed_by)}</strong>` : ""
                  }.
                </div>`
              : hasProof
              ? `<div style="font-size:12px; color:var(--text-muted); line-height:1.4; margin-bottom:8px;">
                  Bukti transfer sudah terkirim. Kasir/dapur akan segera mengonfirmasi pembayaranmu.
                </div>`
              : `<div style="font-size:12px; color:var(--text-muted); line-height:1.4; margin-bottom:8px;">
                  Setelah transfer/scan QRIS, unggah screenshot bukti pembayaran agar kasir bisa segera memverifikasi pesananmu.
                </div>`
          }

          ${
            hasProof
              ? `<div style="display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:8px 0;">
                  <span style="display:inline-flex; align-items:center; gap:5px; background:#DCFCE7; color:#166534; border-radius:999px; padding:5px 10px; font-size:12px; font-weight:700;">
                    ✅ Bukti Pembayaran Terlampir
                  </span>
                  <button type="button" class="btn-secondary" style="padding:7px 10px; font-size:12px;" onclick="openPaymentProofPreview(${safeOrderId})">
                    👁️ Lihat Bukti
                  </button>
                </div>`
              : ""
          }

          ${
            hasProof && proofBlobUrl
              ? `<div style="margin-bottom:8px; border-radius:10px; overflow:hidden; border:1px solid var(--border); background:#FFF; text-align:center;">
                  <img src="${escapeHtml(proofBlobUrl)}" alt="Bukti Pembayaran QRIS" style="max-height:140px; width:auto; max-width:100%; display:block; margin:0 auto;" />
                </div>`
              : ""
          }

          ${
            !isPaid
              ? `<div
                  ondragover="handleQrisProofDragOver(event, ${safeOrderId})"
                  ondragleave="handleQrisProofDragLeave(event)"
                  ondrop="handleQrisProofDrop(event, ${safeOrderId})"
                  style="border:2px dashed ${isDragOver ? "#059669" : "#10B981"}; background:${isDragOver ? "#D1FAE5" : "#ECFDF5"}; border-radius:16px; padding:16px; text-align:center; transition:background 0.15s, border-color 0.15s;"
                >
                  <div style="font-size:12px; color:#065F46; margin-bottom:10px;">
                    ${isDragOver ? "Lepaskan foto bukti di sini" : "Seret & lepaskan foto bukti pembayaran di sini"}
                  </div>
                  <label
                    style="display:inline-flex; align-items:center; justify-content:center; gap:6px; padding:10px 14px; border-radius:11px; background:linear-gradient(135deg, #065F46, #047857); color:#FFFFFF; font-size:13px; font-weight:700; cursor:${isUploadingProof ? "wait" : "pointer"}; opacity:${isUploadingProof ? "0.7" : "1"};"
                  >
                    ${hasProof ? "🔄 Ganti Foto" : "📷 Pilih dari Galeri HP"}
                    <input
                      type="file"
                      accept="image/*"
                      style="display:none;"
                      ${isUploadingProof ? "disabled" : ""}
                      onchange="handleQrisProofFileChange(event, ${safeOrderId})"
                    />
                  </label>
                  ${
                    isUploadingProof
                      ? `<div role="status" style="font-size:12px; font-weight:700; color:#065F46; margin-top:10px;">Mengompres &amp; mengunggah bukti...</div>`
                      : ""
                  }
                </div>`
              : ""
          }
        </div>

        <div style="display:flex; flex-direction:column; gap:8px;">
          <button type="button" class="btn-secondary" style="width:100%; padding:11px;" onclick="closeQrisModal()">
            Selesai & Pantau Pesanan
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderPaymentProofPreviewModal() {
  const preview = state.paymentProofPreview;
  if (!preview) return "";

  const orderId = String(preview.orderId || preview.id || preview.order_id || "").trim();
  const order =
    (state.paymentProofPreviewOrder && state.paymentProofPreviewOrder.id === orderId
      ? state.paymentProofPreviewOrder
      : null) ||
    (Array.isArray(state.orders) ? state.orders.find((item) => item.id === orderId) : null) ||
    (Array.isArray(state.kitchenOrders)
      ? state.kitchenOrders.find((item) => item.id === orderId)
      : null) ||
    (state.qrisModalOrder && state.qrisModalOrder.id === orderId ? state.qrisModalOrder : null) ||
    (preview.id ? preview : null);
  const queueNumber = preview.queueNumber ?? (order ? order.queue_number : null);
  const code = preview.shortCode || (orderId && typeof getShortOrderCode === "function" ? getShortOrderCode(orderId) : "");
  const customerName = preview.customerName || (order && order.customer_name) || "";
  const totalAmount = preview.totalAmount ?? (order ? order.total_amount : null);
  const paymentStatus = preview.paymentStatus || (order && order.payment_status) || "";
  const imageUrl =
    preview.imageUrl ||
    preview.image_url ||
    (order && order.payment_proof_file && typeof getCachedPaymentProofUrl === "function"
      ? getCachedPaymentProofUrl(order.id, order.payment_proof_file)
      : "");
  const safeOrderId = inlineJsString(orderId);

  return `
    <div class="modal-backdrop center-align" onclick="if (event.target === this) closePaymentProofPreview()">
      <section class="center-modal-card" style="width:min(720px, 94vw); max-height:90vh; overflow-y:auto;">
        <div class="sheet-header">
          <div>
            <h2 class="sheet-title">Bukti Pembayaran QRIS</h2>
            <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">
              ${queueNumber !== null && queueNumber !== undefined ? `Antrean #${String(queueNumber).padStart(2, "0")}` : `Kode Pesanan ${escapeHtml(code || "-")}`}
              ${customerName ? ` • ${escapeHtml(customerName)}` : ""}
              ${totalAmount !== null && totalAmount !== undefined ? ` • ${formatRupiah(totalAmount)}` : ""}
            </div>
          </div>
          <button type="button" class="close-btn" aria-label="Tutup" onclick="closePaymentProofPreview()">✕</button>
        </div>

        <div style="min-height:180px; display:flex; align-items:center; justify-content:center; padding:12px; text-align:center;">
          ${
            preview.loading
              ? `<div role="status" style="color:var(--text-muted);">Memuat bukti pembayaran...</div>`
              : preview.error
              ? `<div style="color:var(--danger);">
                  <div style="margin-bottom:12px;">${escapeHtml(preview.error)}</div>
                  <button type="button" class="btn-secondary" onclick="openPaymentProofPreview(${safeOrderId})">Muat Ulang</button>
                </div>`
              : imageUrl
              ? `<img src="${escapeHtml(imageUrl)}" alt="Bukti Pembayaran QRIS" style="max-width:100%; max-height:60vh; object-fit:contain; border-radius:12px;">`
              : `<div style="color:var(--text-muted);">Bukti pembayaran belum tersedia.</div>`
          }
        </div>

        ${
          state.user &&
          ["staff", "admin"].includes(state.user.role) &&
          paymentStatus !== "paid" &&
          orderId
            ? `<button type="button" class="btn-add" style="width:100%; margin-top:8px;" onclick="changeOrderStatus(${safeOrderId}, null, 'paid').then(() => closePaymentProofPreview())">
                ✅ Konfirmasi Lunas
              </button>`
            : ""
        }
      </section>
    </div>
  `;
}