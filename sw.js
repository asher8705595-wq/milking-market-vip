// האפליקציה תמיד נטענת מהרשת (גרסה אחרונה). אם אין רשת, מוצגת הגרסה האחרונה שנשמרה.
const C = 'vip-4';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || /\.mp4$/.test(u.pathname)) return;
  const save = r => { if (r.ok && r.status === 200) { const c = r.clone(); caches.open(C).then(x => x.put(e.request, c)); } return r; };
  if (/\/(logos|posters)\//.test(u.pathname)) e.respondWith(caches.match(e.request).then(m => m || fetch(e.request).then(save)));
  else e.respondWith(fetch(e.request, e.request.mode === 'navigate' ? { cache: 'no-cache' } : {}).then(save).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch (_) {}
  e.waitUntil(self.registration.showNotification(String(d.title || 'חולבים את השוק'), { body: String(d.body || ''), icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag, dir: 'rtl', lang: 'he', data: { url: /^#[a-z]+$/.test(d.url || '') ? d.url : '#trades' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const h = (e.notification.data || {}).url || '#trades';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(L => { const c = L.find(x => x.url.startsWith(self.registration.scope)); if (c) { c.postMessage({ go: h.slice(1) }); return c.focus(); } return self.clients.openWindow('./' + h); }));
});
