// האפליקציה תמיד נטענת מהרשת (גרסה אחרונה). אם אין רשת, מוצגת הגרסה האחרונה שנשמרה.
const C = 'vip-3';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || /\.mp4$/.test(u.pathname)) return;
  const save = r => { if (r.ok && r.status === 200) { const c = r.clone(); caches.open(C).then(x => x.put(e.request, c)); } return r; };
  if (/\/(logos|posters)\//.test(u.pathname)) e.respondWith(caches.match(e.request).then(m => m || fetch(e.request).then(save)));
  else e.respondWith(fetch(e.request, e.request.mode === 'navigate' ? { cache: 'no-cache' } : {}).then(save).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
