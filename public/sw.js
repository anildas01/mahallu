// Mahallu Fund PWA Service Worker (v2)
// Fast pass-through for all API/data requests; shows a clean instant retry screen
// ONLY when the device is truly offline during top-level page navigation.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const OFFLINE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Offline | Mahallu Fund</title>
  <style>
    body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#F8FAFC;color:#0F172A;font-family:system-ui,-apple-system,sans-serif;padding:24px}
    .card{max-width:360px;width:100%;background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:24px;text-align:center;box-shadow:0 1px 3px rgba(15,23,42,.06)}
    h1{margin:0 0 8px;font-size:18px;font-weight:700}
    p{margin:0 0 20px;font-size:14px;color:#64748B;line-height:1.5}
    button{background:#047857;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-size:14px;font-weight:600;cursor:pointer;width:100%}
  </style>
</head>
<body>
  <div class="card">
    <h1>Connection Unavailable</h1>
    <p>Please check your internet connection and tap retry to open Mahallu Fund.</p>
    <button onclick="window.location.reload()">Retry</button>
  </div>
</body>
</html>`;

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") {
    return;
  }
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(OFFLINE_HTML, {
          status: 503,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    ),
  );
});
