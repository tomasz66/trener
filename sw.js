// Powiadomienia i szybki start. Strona otwiera się z pamięci telefonu, a nowa wersja dociąga się w tle na następne otwarcie.
const SKLAD = 'trener-pliki-1';
const STRONA = './';
const zWersja = (t) => [...t.matchAll(/(?:src|href)="([^"]+\?w=[0-9a-f]+)"/g)].map((x) => new URL(x[1], self.registration.scope).href);

// Najpierw komplet plików nowej wersji, dopiero potem sama strona. Dzięki temu nigdy nie ma pół wersji.
async function nowaWersja() {
  const o = await fetch(STRONA, { cache: 'no-store' }); if (!o.ok) { return false; }
  const t = await o.clone().text(); const c = await caches.open(SKLAD); const st = await c.match(STRONA);
  if (st && (await st.text()) === t) { return false; }

  const l = [...new Set(zWersja(t))];
  await Promise.all(l.map(async (u) => {
    if (await c.match(u)) { return; }
    const p = await fetch(u, { cache: 'no-store' }); if (!p.ok) { throw new Error(u); }
    await c.put(u, p);
  }));
  await c.put(STRONA, o); const strona = new URL(STRONA, self.registration.scope).href;
  await Promise.all((await c.keys()).filter((k) => k.url !== strona && !l.includes(k.url) && !/\/foto\//.test(k.url)).map((k) => c.delete(k)));
  return true;
}
async function zPamieci(q) {
  const c = await caches.open(SKLAD); const jest = await c.match(q); if (jest) { return jest; }
  const o = await fetch(q); if (o.ok && o.status === 200) { await c.put(q, o.clone()); }
  return o;
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(nowaWersja().catch(() => {})); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) { return; }
  if (e.request.mode === 'navigate') {
    if (!u.href.split(/[?#]/)[0].replace(/index\.html$/, '').endsWith(new URL(self.registration.scope).pathname)) { return; }
    e.respondWith(caches.open(SKLAD).then((c) => c.match(STRONA)).then((x) => x || fetch(e.request)));
    e.waitUntil(nowaWersja().catch(() => {})); return;
  }
  if (u.searchParams.has('w') || /\.(webp|jpg|png|woff2)$/.test(u.pathname)) { e.respondWith(zPamieci(e.request)); }
});
// Pociągnięcie w dół czeka na nową wersję, zanim wczyta stronę od nowa
self.addEventListener('message', (e) => { if (e.data === 'nowa' && e.ports[0]) { e.waitUntil(nowaWersja().catch(() => false).then((x) => e.ports[0].postMessage(x))); } });

self.addEventListener('push', (e) => { const d = e.data ? e.data.json() : {}; e.waitUntil(self.registration.showNotification(d.t || 'Trener', { body: d.b || '', icon: 'ikona.png', badge: 'ikona.png', data: { u: d.u || './' } })); });
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => { const w = l.find((x) => 'focus' in x); return w ? w.focus() : clients.openWindow(e.notification.data.u); })); });
