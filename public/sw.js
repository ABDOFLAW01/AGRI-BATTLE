const CACHE_NAME = 'agri-battle-shell-v1'
const APP_SHELL = ['/', '/manifest.webmanifest', '/app-icon-192.png', '/app-icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      await cache.addAll(APP_SHELL)
      const shell = await cache.match('/')
      if (!shell) throw new Error('The AGRI BATTLE app shell could not be cached.')
      const html = await shell.text()
      const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
        .map((match) => match[1])
      if (assets.length === 0) throw new Error('The AGRI BATTLE app assets could not be found.')
      await cache.addAll(assets)
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('agri-battle-shell-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedShell = await caches.match('/')
        if (cachedShell) return cachedShell
        throw new Error('The AGRI BATTLE app shell is not available offline.')
      }),
    )
    return
  }

  if (!['script', 'style', 'image', 'font'].includes(request.destination)) return
  event.respondWith(
    fetch(request).then(async (response) => {
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME)
        await cache.put(request, response.clone())
      }
      return response
    }).catch(async () => {
      const cached = await caches.match(request)
      if (cached) return cached
      throw new Error(`The requested app asset is not available offline: ${url.pathname}`)
    }),
  )
})
