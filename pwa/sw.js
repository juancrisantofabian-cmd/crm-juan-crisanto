// Service worker: hace la página instalable y muestra los avisos (push). No guarda nada en caché,
// así el panel siempre muestra datos frescos del servidor.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'Nuevo mensaje', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Nuevo mensaje', {
    body: d.body || '', tag: d.tag || 'crm', renotify: true,
    icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/hoy' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/hoy';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if (w.url.includes('/hoy') && 'focus' in w) { w.postMessage({ recargar: true }); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
