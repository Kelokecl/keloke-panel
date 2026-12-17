self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('push', event => {
  let message;
  try { message = event.data?.json(); } catch { return; }
  if (message?.test === true) {
    event.waitUntil(self.registration.showNotification('Prueba de avisos · Keloke', {
      body: 'Los avisos están llegando a este dispositivo.', icon: '/keloke-inbox-192.png',
      tag: 'keloke-push-test', data: { target: '/whatsapp' },
    }));
    return;
  }
  if (!/^\d{1,19}$/.test(message?.id ?? '')) return;
  event.waitUntil(self.registration.showNotification(
    message.priority ? 'WhatsApp · requiere revisión' : 'Nuevo WhatsApp en Keloke',
    {
      body: 'Toca para abrir la conversación.',
      icon: '/keloke-inbox-192.png',
      tag: `keloke-wa-${message.id}`,
      data: { target: `/whatsapp?m=${message.id}` },
    },
  ));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const value = event.notification.data?.target || '';
  const target = value === '/instagram' || /^\/whatsapp\?m=\d{1,19}$/.test(value) ? value : '/whatsapp';
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = tabs.find(client => new URL(client.url).pathname === '/whatsapp') ||
      tabs.find(client => new URL(client.url).origin === self.location.origin);
    if (tab) {
      try {
        const next = await tab.navigate(target);
        if (next) { await next.focus(); return; }
      } catch { /* Fall back to a new app window. */ }
    }
    await self.clients.openWindow(target);
  })());
});
