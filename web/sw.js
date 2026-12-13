const CACHE_NAME = "hanin-cooking-shell-v51";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/css/base.css?v=1",
  "/css/layout-nav.css?v=4",
  "/css/menu-cart.css?v=6",
  "/css/history-profile.css?v=3",
  "/css/modals-forms.css?v=3",
  "/css/staff-admin.css?v=3",
  "/js/state.js?v=20",
  "/js/api.js?v=10",
  "/js/cart-checkout.js?v=10",
  "/js/customer-auth-profile.js?v=1",
  "/js/customer-menu.js?v=4",
  "/js/customer-history.js?v=2",
  "/js/customer-checkout-modals.js?v=3",
  "/js/staff-kitchen.js?v=3",
  "/js/admin-catalog.js?v=2",
  "/js/admin-store-settings.js?v=1",
  "/js/admin-dashboard.js?v=4",
  "/js/main.js?v=21",
  "/manifest.webmanifest",
];

const DEFAULT_NOTIFICATION_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 192 192'%3E%3Crect width='192' height='192' rx='44' fill='%230F241D'/%3E%3Cpath d='M60 126c0-30 24-57 72-60-3 48-30 72-60 72-9 0-12-6-12-12z' fill='%23E85D2A'/%3E%3C/svg%3E";

function sanitizeNotificationPath(rawUrl) {
  if (typeof rawUrl !== "string") return "/";
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "/";
  return trimmed;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const notificationUrl = sanitizeNotificationPath(payload.url);
  const notificationIcon =
    typeof payload.icon === "string" && payload.icon.trim()
      ? payload.icon.trim()
      : DEFAULT_NOTIFICATION_ICON;
  const notificationBadge =
    typeof payload.badge === "string" && payload.badge.trim()
      ? payload.badge.trim()
      : notificationIcon;

  event.waitUntil(
    self.registration.showNotification(payload.title || "Hanin Cooking", {
      body: payload.body || "Ada pembaruan pesanan.",
      icon: notificationIcon,
      badge: notificationBadge,
      tag: payload.tag || "hanin-cooking-order",
      renotify: true,
      vibrate: [220, 100, 220, 100, 260],
      data: { url: notificationUrl },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = sanitizeNotificationPath(event.notification.data?.url);
  const targetUrl = new URL(path, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const existingClient = clients.find(
        (client) => new URL(client.url).origin === self.location.origin
      );
      if (existingClient) {
        await existingClient.navigate(targetUrl);
        return existingClient.focus();
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  if (url.pathname.startsWith("/api/")) {
    return;
  }

  if (event.request.method !== "GET") {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        const cloned = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, cloned));
        return networkResponse;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match("/index.html")))
  );
});