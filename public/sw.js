// Recibe los avisos push y los muestra, aunque la página esté cerrada.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'FESA Gestión', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'FESA Gestión';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/fesa-icon.png',
      badge: '/fesa-icon.png',
      tag: data.tag || undefined,
      data: { url: data.url || '/notifications' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of all) {
        if ('focus' in c) {
          await c.focus();
          try { if ('navigate' in c) await c.navigate(url); } catch (e) { /* ignorar */ }
          return;
        }
      }
      await self.clients.openWindow(url);
    })()
  );
});
