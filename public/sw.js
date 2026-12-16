self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'CareFlow • Promemoria Terapia',
    body: 'Tocca per confermare o posticipare la tua dose.',
    tag: 'careflow-dose',
    url: '/',
    doseLogId: null,
    actions: [
      { action: 'CONFIRM', title: '✅ Presa ora' },
      { action: 'SNOOZE_30', title: '⏰ +30 minuti' },
      { action: 'PICK_TIME', title: '🕒 Scegli orario' },
    ],
  };

  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: payload.tag || 'careflow-alert',
      renotify: true,
      data: {
        url: payload.url || '/',
        doseLogId: payload.doseLogId || null,
      },
      actions: payload.actions || [],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const doseLogId = data.doseLogId;
  const action = event.action;

  if (doseLogId && (action === 'CONFIRM' || action === 'SNOOZE_30')) {
    event.waitUntil(
      fetch('/api/doses/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: action === 'CONFIRM' ? 'CONFIRM' : 'SNOOZE_30',
          doseLogId,
        }),
      }).then(() => self.clients.openWindow('/'))
    );
    return;
  }

  const targetUrl =
    doseLogId && action === 'PICK_TIME'
      ? `/?snoozeDose=${encodeURIComponent(doseLogId)}`
      : data.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
