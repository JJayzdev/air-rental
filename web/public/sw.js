/* global self, caches, URL, fetch, Response */
// Only the static offline page is stored. Never cache accounts, prices or bookings.
const cacheName = 'air-offline-v1'
self.addEventListener('install', (event) =>
  event.waitUntil(caches.open(cacheName).then((cache) => cache.add('/offline.html'))),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('air-offline-') && k !== cacheName)
            .map((k) => caches.delete(k)),
        ),
      ),
  ),
)
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (
    request.method !== 'GET' ||
    request.mode !== 'navigate' ||
    new URL(request.url).origin !== self.location.origin
  )
    return
  event.respondWith(
    fetch(request).catch(async () =>
      (await caches.open(cacheName))
        .match('/offline.html')
        .then((page) => page || Response.error()),
    ),
  )
})
