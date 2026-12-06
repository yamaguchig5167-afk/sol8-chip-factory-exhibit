/* オフライン起動用（http で配ったときだけ使う。USB の file:// では使わない）
   版を上げるときは VERSION を変える。全部取り込めたときだけ新しい版に切り替える */
const VERSION = 'chipx-2026-12-06d';
const FILES = ['./', './index.html', './admin.html', './css/style.css', './js/qrc.min.js', './js/content.js', './js/art.js', './js/kiosk.js', './js/app.js'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('chipx-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
