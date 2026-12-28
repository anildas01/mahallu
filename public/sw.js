// Minimal Service Worker for Mahallu Fund PWA installability.
// Pass-through network fetch so live financial ledger data is never served stale.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Default browser network handling
});
