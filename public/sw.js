const CACHE_NAME = 'vibration-app-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'Thong bao', body: event.data ? event.data.text() : '' };
  }

  const type = data.type || data.data?.type;
  const duration = parseInt(data.duration || data.data?.duration || 1000);

  if (type === 'VIBRATE' || type === 'vibrate') {
    event.waitUntil(
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
        clientList.forEach((client) => {
          client.postMessage({ type: 'VIBRATE', duration });
        });

        if (navigator.vibrate) {
          navigator.vibrate(duration);
        }
      })
    );
  }

  const title = data.title || 'Lenh he thong';
  const body = data.body || data.message || data.data?.message || `Rung ${duration}ms`;
  const options = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-72.png',
    vibrate: [duration],
    data: data,
    requireInteraction: false,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.openWindow('/client')
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
