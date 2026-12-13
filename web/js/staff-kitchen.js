/* Modul ini menangani operasi dapur dan panel administrasi. */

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

function renderScreenWakeLockButton(compact = true) {
  const enabled = Boolean(state.keepScreenAwake);
  const locked = Boolean(state.wakeLockActive);
  let stateClass = "is-off";
  let label = compact ? "Layar Nyala: OFF" : "Layar Tetap Nyala: NONAKTIF";

  if (enabled && locked) {
    stateClass = "is-on";
    label = compact ? "Layar Nyala: ON" : "Layar Tetap Nyala: AKTIF";
  } else if (enabled) {
    stateClass = "is-standby";
    label = compact ? "Layar Nyala: SIAGA" : "Layar Tetap Nyala: SIAGA";
  }

  return `
    <button
      type="button"
      class="wake-lock-btn ${stateClass}"
      onclick="toggleKeepScreenAwake()"
      aria-pressed="${enabled ? "true" : "false"}"
      title="Cegah layar HP/tablet mati otomatis saat dipakai sebagai kasir"
    >
      <span class="wake-lock-dot" aria-hidden="true"></span>
      <span>${enabled ? "☀️" : "🌙"} ${label}</span>
    </button>
  `;
}

function renderNotificationToolsCard(options = {}) {
  const showDownload = Boolean(options.showDownload);
  const isStaff = typeof isInternalStaffOrAdmin === "function" && isInternalStaffOrAdmin();
  return `
    <div class="card-box" style="background:#FAF7F0;">
      <div class="section-heading">🔔 Pengaturan Notifikasi Perangkat</div>
      <div style="font-size:12.5px; margin-bottom:8px;">
        Izin notifikasi browser: <strong>${escapeHtml(getNotificationPermissionLabel())}</strong>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn-secondary" onclick="requestBrowserNotification()">🔔 Aktifkan Notifikasi & Suara</button>
        <button type="button" class="btn-secondary" onclick="openAppNotificationSettings()">⚙️ Buka Pengaturan Notifikasi</button>
      </div>
      <div style="font-size:11.5px; color:var(--text-muted); margin-top:6px;">
        Browser tidak mengizinkan situs membuka halaman pengaturan HP secara langsung, jadi tombol di atas menampilkan jalur menu yang tepat untuk perangkatmu.
      </div>
      ${
        isStaff
          ? `
            <div style="border-top:1px dashed var(--border-subtle); margin-top:10px; padding-top:10px;">
              <div style="font-size:12px; font-weight:700; margin-bottom:6px;">☀️ Mode Layar Kasir (Cegah Layar Mati Otomatis)</div>
              <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                ${renderScreenWakeLockButton(false)}
              </div>
              <div style="font-size:11.5px; color:var(--text-muted); margin-top:6px;">
                Menjaga layar HP/tablet tetap menyala selama membuka tab atau PWA ini untuk perangkat kasir. Otomatis aktif kembali saat aplikasi dibuka ulang dan otomatis mati saat keluar akun.
              </div>
            </div>
          `
          : ""
      }
      ${
        showDownload
          ? `
            <div style="border-top:1px dashed var(--border-subtle); margin-top:10px; padding-top:10px;">
              <div style="font-size:12px; font-weight:700; margin-bottom:6px;">⬇️ Unduh File Suara (untuk dipasang di pengaturan notifikasi HP)</div>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn-secondary" onclick="downloadNotificationSoundFile(state.store.notif_sound, 'orderan-masuk')">📥 Suara Orderan Masuk</button>
                <button type="button" class="btn-secondary" onclick="downloadNotificationSoundFile(state.store.customer_notif_sound, 'status-pesanan')">📥 Suara Status Pesanan</button>
              </div>
            </div>
          `
          : ""
      }
    </div>
  `;
}

function renderStaffLoginGate(targetTitle) {
  const brandName = typeof getStoreDisplayName === "function" ? getStoreDisplayName() : "Hanin Cooking";
  return `
    <div class="staff-topbar">
      <div>
        <div class="kasir-brand-badge">
          <span class="kasir-live-dot" aria-hidden="true"></span>
          <span>POS & DAPUR GATE</span>
        </div>
        <div class="kasir-title-main">${escapeHtml(brandName)} • ${targetTitle}</div>
      </div>
      <button type="button" class="btn-secondary" style="padding:6px 11px;" onclick="navigateTo('customer')">← Ke Menu</button>
    </div>
    <main class="section-wrap">
      <div class="kasir-login-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <h2 style="margin:0; font-size:18px; color:var(--emerald-dark);">Otorisasi ${targetTitle}</h2>
          <span class="mono" style="font-size:11px; font-weight:700; color:var(--sambal-orange);">PIN AKSES</span>
        </div>
        <p style="margin:0 0 14px; font-size:13px; color:var(--text-muted);">
          Masukkan nomor HP dan PIN akun staf atau owner yang terdaftar di meja kasir.
        </p>
        <form onsubmit="handleAuthSubmit(event, 'login')">
          <div class="form-group">
            <label class="form-label">Nomor HP Terdaftar</label>
            <input type="tel" name="phone" class="form-input mono" placeholder="08xxxxxxxxxx" required />
          </div>
          <div class="form-group">
            <label class="form-label">PIN Kasir / Owner</label>
            <input type="password" name="pin" inputmode="numeric" maxlength="6" class="form-input mono" placeholder="••••••" required />
          </div>
          <button type="submit" class="btn-primary">🔓 Buka Meja ${targetTitle}</button>
        </form>
      </div>
      <div style="margin-top:12px;">
        ${renderNotificationToolsCard({ showDownload: true })}
      </div>
    </main>
  `;
}

function renderKitchenView() {
  if (
    !state.user ||
    !state.user.session_token ||
    (state.user.role !== "staff" && state.user.role !== "admin")
  ) {
    return renderStaffLoginGate("Layar Dapur");
  }

  const brandName = typeof getStoreDisplayName === "function" ? getStoreDisplayName() : "Hanin Cooking";
  const pushLabel =
    state.notifPermission === "granted" && state.pushSubscribed
      ? "Push + Suara Aktif"
      : state.realtimeAlertEnabled
      ? "Suara Real-Time Aktif"
      : "Aktifkan Suara & Notif";

  return `
    ${renderNotifRequirementBanner()}
    <div class="staff-topbar">
      <div>
        <div class="kasir-brand-badge">
          <span class="kasir-live-dot" aria-hidden="true"></span>
          <span>DAPUR LIVE</span>
        </div>
        <div class="kasir-title-main">👨‍🍳 Layar Dapur ${escapeHtml(brandName)}</div>
        <div class="kasir-subtitle">Halo, ${escapeHtml(state.user.name)}</div>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
        ${renderScreenWakeLockButton(true)}
        <button type="button" class="btn-secondary" style="padding:6px 10px;" onclick="requestBrowserNotification()">📲 ${pushLabel}</button>
        <button type="button" class="btn-secondary" style="padding:6px 10px;" onclick="playOrderSound()">🔔 Tes Suara</button>
        <button type="button" class="btn-secondary" style="padding:6px 10px;" onclick="handleLogout()">Keluar</button>
      </div>
    </div>

    <main class="section-wrap">
      <details style="margin-bottom:12px;">
        <summary style="cursor:pointer; font-weight:700; font-size:13px; padding:6px 2px;">⚙️ Pengaturan Notifikasi, Layar Kasir & Unduh Suara</summary>
        ${renderNotificationToolsCard({ showDownload: true })}
      </details>

      <div class="section-heading">
        <span>Antrean Pesanan Aktif</span>
        <span class="mono">${state.kitchenOrders.length} pesanan</span>
      </div>

      ${
        state.kitchenOrders.length === 0
          ? `<div class="card-box" style="text-align:center; padding:32px; color:var(--text-muted);">Belum ada pesanan aktif yang perlu dimasak.</div>`
          : state.kitchenOrders
              .map((ord) => {
                const cashChange =
                  ord.payment_method === "cash" && ord.cash_tendered > ord.total_amount
                    ? ord.cash_tendered - ord.total_amount
                    : 0;
                const isQris = ord.payment_method === "qris";
                const hasProof = Boolean(ord.payment_proof_file && String(ord.payment_proof_file).trim());
                return `
                  <article class="card-box" style="border-left: 5px solid var(--sambal-orange);">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                      <div style="display:flex; align-items:center; gap:8px;">
                        <span class="queue-badge" style="font-size:16px;">#${String(ord.queue_number).padStart(2, "0")}</span>
                        <div>
                          <div style="font-weight:800;">${escapeHtml(ord.customer_name)}</div>
                          <div style="font-size:12px; color:var(--text-muted);">
                            ${ord.order_mode === "delivery" ? "🛵 Alamat:" : "🛍️ Ambil:"} <strong>${escapeHtml(ord.delivery_location)}</strong>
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
                      ${
                        ord.payment_method === "cash" && ord.cash_tendered > 0
                          ? `<div class="mono" style="font-size:11.5px; color:var(--emerald-dark); margin-top:6px;">
                              💵 Tunai: ${formatRupiah(ord.cash_tendered)} • Kembalian: ${formatRupiah(cashChange)}
                            </div>`
                          : ""
                      }
                      ${
                        isQris
                          ? `<div style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border-subtle); display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                              <span style="font-size:12px; font-weight:700; color:${
                                ord.payment_status === "paid"
                                  ? "var(--success)"
                                  : hasProof
                                  ? "#B45309"
                                  : "var(--text-muted)"
                              };">
                                ${
                                  ord.payment_status === "paid"
                                    ? "✅ Pembayaran QRIS Terkonfirmasi"
                                    : hasProof
                                    ? "📸 Pelanggan sudah upload bukti QRIS"
                                    : "⏳ Menunggu pelanggan upload bukti QRIS"
                                }
                              </span>
                              ${
                                hasProof
                                  ? `<button
                                      type="button"
                                      class="btn-secondary"
                                      style="padding:5px 10px; font-size:12px; font-weight:700;"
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

                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                      <div>
                        <span class="mono" style="font-weight:700;">${formatRupiah(ord.total_amount)}</span>
                        <button
                          type="button"
                          class="badge"
                          style="border:none; cursor:pointer; margin-left:6px; background:${ord.payment_status === "paid" ? "#DCFCE7" : "#FEE2E2"}; color:${ord.payment_status === "paid" ? "#166534" : "#991B1B"};"
                          onclick="changeOrderStatus(${inlineJsString(ord.id)}, null, '${ord.payment_status === "paid" ? "unpaid" : "paid"}')"
                        >
                          ${ord.payment_method.toUpperCase()}: ${ord.payment_status === "paid" ? "LUNAS ✓" : "BELUM BAYAR"}
                        </button>
                      </div>

                      <div style="display:flex; gap:6px;">
                        ${
                          ord.order_status === "queued"
                            ? `<button type="button" class="btn-add" onclick="changeOrderStatus(${inlineJsString(ord.id)}, 'cooking')">🔥 Mulai Masak</button>`
                            : ""
                        }
                        ${
                          ord.order_status === "cooking"
                            ? `<button type="button" class="btn-add" style="background:#1E40AF;" onclick="changeOrderStatus(${inlineJsString(ord.id)}, 'delivering')">🛵 Antar / Siap</button>`
                            : ""
                        }
                        ${
                          ["queued", "cooking", "delivering"].includes(ord.order_status)
                            ? `<button type="button" class="btn-add" style="background:var(--success);" onclick="changeOrderStatus(${inlineJsString(ord.id)}, 'completed', 'paid')">✅ Selesai</button>`
                            : ""
                        }
                      </div>
                    </div>
                  </article>
                `;
              })
              .join("")
      }
    </main>
  `;
}