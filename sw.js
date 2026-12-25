// Trang trại V2 – service worker
// Mở app tức thì: trả bản đã lưu trong máy ngay, đồng thời tải bản mới ở nền;
// nếu index.html có thay đổi thì báo app hiện nút "Tải lại".
var CACHE = 'trai-v2-3';
// Chỉ đụng tới bộ nhớ đệm CỦA APP NÀY (tên bắt đầu bằng 'trai-v2-'; app V1 dùng 'trai-ga-'): các app khác cùng tên miền github.io giữ nguyên.
var MINE = /^trai-v2-/;
// Chỉ lưu trang app và tệp của chính trang (icon, manifest) + thư viện đọc phiếu (pdf.js, tesseract) – có giới hạn số mục.
var MAX_ITEMS = 60;
function keep(url) { return url.origin === self.location.origin || /cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com/.test(url.hostname); }
function trim(c) { return c.keys().then(function (ks) { if (ks.length <= MAX_ITEMS) return; return Promise.all(ks.slice(0, ks.length - MAX_ITEMS).map(function (k) { return c.delete(k); })); }); }
self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(['./', './manifest.webmanifest', './icon-192.png']).catch(function () {}); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return MINE.test(k) && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
function sig(r) { return r ? (r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length') || '') : ''; }
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;                                      // gọi máy chủ Apps Script: không đụng tới
  if (/script\.google|googleusercontent|googleapis/.test(url.hostname)) return;
  if (url.origin === self.location.origin && /\.gs$/.test(url.pathname)) return;   // Code.gs: không lưu
  if (!keep(url)) return;                                                // trang khác: để trình duyệt tự xử lý, không lưu
  var page = req.mode === 'navigate';
  // App tự hỏi "có bản mới chưa" (checkAppUpdate): luôn lấy từ mạng, cất xong mới trả lời để lần tải lại ngay sau đó mở đúng bản mới
  if (!page && url.origin + url.pathname === self.registration.scope) {
    e.respondWith(fetch(req).then(function (res) {
      if (!res.ok) return res;
      return caches.open(CACHE).then(function (c) { return c.put(new Request(self.registration.scope), res.clone()); }).catch(function () {}).then(function () { return res; });
    }));
    return;
  }
  var key = page ? new Request(new URL('./', self.registration.scope).href) : req;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(key, { ignoreSearch: page }).then(function (old) {
      var net = (page ? fetch(key.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req)).then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) {
          var changed = old && page && sig(old) !== sig(res);
          var put = c.put(key, res.clone()).then(function () { return trim(c); }).catch(function () {});
          try { e.waitUntil(put); } catch (_) { /* bỏ qua */ }
          // đợi trang mới chạy xong rồi mới báo (báo ngay thì trang cũ đang đóng nhận mất)
          if (changed) return new Promise(function (ok) { setTimeout(ok, 2000); }).then(function () {
            return self.clients.matchAll({ type: 'window' }).then(function (cl) { cl.forEach(function (x) { x.postMessage('new-version'); }); return res; });
          });
        }
        return res;
      }).catch(function () { return old || (page ? new Response('<meta charset="utf-8"><p style="font:16px sans-serif;padding:24px">Chưa có mạng và máy chưa lưu app. Hãy mở lại khi có mạng.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }) : Response.error()); });
      if (old) { e.waitUntil(net); return old; }                          // có bản trong máy → mở ngay
      return net;
    });
  }));
});
// Báo phiếu chờ duyệt khi app đã đóng: máy chủ gửi tin RỖNG (không có số liệu), ở đây hiện câu báo cố định.
var thu = 0;   // vừa bấm bật: tin tới trong 60 giây là tin thử
self.addEventListener('message', function (e) { if (e.data === 'push-thu') thu = Date.now(); });
self.addEventListener('push', function (e) {
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cl) {
    var test = Date.now() - thu < 60000; thu = 0;
    cl = cl.filter(function (c) { return c.url.indexOf(self.registration.scope) === 0; });   // app V1 cùng tên miền: không đụng tới
    if (!test) cl.forEach(function (c) { c.postMessage('subs'); });
    // app đang mở trước mặt: cửa sổ duyệt tự hiện, khỏi báo thêm (Safari bắt buộc luôn phải hiện)
    if (!test && /Chrome\//.test(self.navigator.userAgent) && cl.some(function (c) { return c.visibilityState === 'visible'; })) return;
    return self.registration.showNotification(test ? 'Đã bật báo phiếu mới' : 'Có phiếu chờ duyệt', { body: test ? 'Máy này sẽ được báo khi người nhập gửi số liệu.' : 'Người nhập vừa gửi số liệu. Bấm để mở app và duyệt.', icon: './icon-192.png', badge: './icon-192.png', tag: 'phieu', renotify: true });
  }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cl) {
    var c = cl.filter(function (x) { return x.url.indexOf(self.registration.scope) === 0; })[0];
    if (c) { c.postMessage('subs'); return c.focus(); }
    return self.clients.openWindow(self.registration.scope);
  }));
});
