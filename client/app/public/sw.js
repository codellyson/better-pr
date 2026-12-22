// Only here to receive notifications while no better-pr tab is open. It caches nothing.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

const tabs = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true })

self.addEventListener('push', (event) => {
  const { id, title, body, path } = event.data.json()
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, { body, tag: id, icon: '/icon.png', data: { path } }),
    tabs().then(all => all.forEach(tab => tab.postMessage({ type: 'news' }))),
  ]))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { path } = event.notification.data
  event.waitUntil(tabs().then(async ([tab]) => {
    if (!tab)
      return self.clients.openWindow(`/#${path}`)
    tab.postMessage({ type: 'open', path })
    await tab.focus()
  }))
})
