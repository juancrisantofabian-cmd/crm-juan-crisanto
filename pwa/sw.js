// Service worker mínimo: hace la página instalable. No guarda nada en caché,
// así el panel siempre muestra datos frescos del servidor.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
