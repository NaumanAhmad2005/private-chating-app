const name = 'blur-talk-v4'
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(name)
      const html = await (await fetch('/')).text()
      await cache.addAll([
        '/',
        '/manifest.webmanifest',
        '/logo-192.png',
        '/logo-512.png',
        ...Array.from(html.matchAll(/"(\/assets\/[^"]+)"/g), (m) => m[1]),
      ])
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith('blur-talk-') && k !== name) await caches.delete(k)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (
    e.request.method !== 'GET' ||
    u.origin !== self.location.origin ||
    !(u.pathname === '/' || u.pathname.startsWith('/assets/'))
  )
    return
  e.respondWith(
    fetch(e.request)
      .then(async (r) => {
        if (r.ok) await (await caches.open(name)).put(e.request, r.clone())
        return r
      })
      .catch(() => caches.match(e.request)),
  )
})
