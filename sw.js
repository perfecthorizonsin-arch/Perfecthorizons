// Horizon CRM — Service Worker
// Precaches the app shell, falls back to network for everything else, and shows
// Web Push reminders (call-back time, Busy lead ready to call again).
// Bump CACHE_NAME whenever admin.html changes so clients pick up the new version.
const CACHE_NAME = 'horizon-crm-shell-v3';
const APP_SHELL = [
  './admin.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch((err) => console.warn('SW precache failed (non-fatal):', err))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Network-first for navigation/HTML so admins always get the latest build;
// cache-first for static shell assets; everything else (Supabase API calls,
// CDN scripts, Google Drive images) passes straight through to the network.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const isAppShellAsset = url.origin === self.location.origin &&
    APP_SHELL.some((path) => url.pathname.endsWith(path.replace('./', '/')));

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('./admin.html'))
    );
    return;
  }

  if (isAppShellAsset) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req))
    );
  }
});

// ── Web Push ────────────────────────────────────────────────────────────────
// Payload (JSON): { title, body, url, tag }
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'Horizon CRM', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Horizon CRM';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    tag: data.tag || undefined,          // same tag replaces an older notification (no duplicates)
    renotify: !!data.tag,
    icon: './icon-192.png',
    badge: './icon-192.png',
    vibrate: [200, 100, 200],
    requireInteraction: true,
    data: { url: data.url || './admin.html' }
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || './admin.html', self.registration.scope).href;
  const q = new URL(target).searchParams.get('q');
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find((c) => c.url.startsWith(self.registration.scope));
    if (open) {
      await open.focus();
      if (q) open.postMessage({ type: 'open-lead', q });
      return;
    }
    await self.clients.openWindow(target);
  })());
});
