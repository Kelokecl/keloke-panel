// Notification click support for browsers that require ServiceWorkerRegistration.showNotification.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = event.notification.data?.target === '/instagram' ? '/instagram' : '/whatsapp';
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = tabs.find(client => new URL(client.url).origin === self.location.origin);
    if (tab) {
      const next = await tab.navigate(target);
      await next?.focus();
    } else {
      await self.clients.openWindow(target);
    }
  })());
});
