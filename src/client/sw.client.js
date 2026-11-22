/* 428lab POS の Service Worker。/admin/sw.js として配信され、scope は /admin/。
 * 画面の殻(/admin, pos.js, manifest)と商品一覧はネットワーク優先・失敗時キャッシュ。表紙はキャッシュ優先。
 * 購入の送信(POST)には触らない。キューは pos.js が IndexedDB で持つ。
 */
var VERSION = 'pos-v1';
var SHELL = ['/admin', '/admin/pos.js', '/admin/manifest.webmanifest', '/admin/icon.svg'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function networkFirst(req) {
  return fetch(req).then(function (res) {
    if (res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req).then(function (hit) { return hit || new Response('オフラインです', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } }); });
  });
}
function cacheFirst(req) {
  return caches.match(req).then(function (hit) {
    var fetching = fetch(req).then(function (res) {
      if (res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
      return res;
    });
    return hit || fetching;
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var p = url.pathname;
  if (p === '/admin' || p === '/admin/' || p === '/admin/pos.js' || p === '/admin/manifest.webmanifest' || p === '/admin/icon.svg' || p === '/admin/api/catalog') {
    e.respondWith(networkFirst(req));
  } else if (p.indexOf('/covers/') === 0) {
    e.respondWith(cacheFirst(req));
  }
});
