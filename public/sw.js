// Intentionally network-only: never cache private API responses or account data.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Maple Pocket</title><body style="font:16px system-ui;margin:32px;color:#214c3d"><h1>Maple Pocket</h1><p>인터넷 연결을 확인한 뒤 다시 접속해 주세요.</p><a href="/">다시 열기</a></body></html>',
    {headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}}
  )));
});
