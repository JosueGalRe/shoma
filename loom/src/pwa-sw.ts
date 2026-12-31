/// <reference lib="webworker" />

import { ExpirationPlugin } from 'workbox-expiration'
import { createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { registerRoute } from 'workbox-routing'
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies'

import { isReadyCheckAction, NOTIFICATION_ACTION } from './features/notifications/notification-actions'
import { isRecord } from './lib/type-guards'

interface PushPayload {
  body?: string
  icon?: string
  tag?: string
  title?: string
}

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { revision: string | null; url: string }[]
}

function isPushPayload(value: unknown): value is PushPayload {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const body = Reflect.get(value, 'body')
  const icon = Reflect.get(value, 'icon')
  const tag = Reflect.get(value, 'tag')
  const title = Reflect.get(value, 'title')

  return (
    (body === undefined || typeof body === 'string') &&
    (icon === undefined || typeof icon === 'string') &&
    (tag === undefined || typeof tag === 'string') &&
    (title === undefined || typeof title === 'string')
  )
}

precacheAndRoute(self.__WB_MANIFEST) // eslint-disable-line no-underscore-dangle

registerRoute(({ request, sameOrigin, url }) => {
  return sameOrigin && request.mode === 'navigate' && url.pathname === '/'
}, createHandlerBoundToURL('/index.html'))

// Keep the old precache available to open documents until a tab accepts the update.
self.addEventListener('message', (event) => {
  const data: unknown = event.data

  if (typeof data === 'object' && data !== null && 'type' in data && data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting())
  }
})

const OBSOLETE_CACHES = new Set(['mimic-game-assets', 'mimic-game-data', 'shoma-game-assets-v1'])

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => {
      return Promise.all(
        names.flatMap((name) => {
          return OBSOLETE_CACHES.has(name) ? [caches.delete(name)] : []
        }),
      )
    }),
  )
})

registerRoute(
  ({ url }) => {
    return (
      (url.hostname === 'ddragon.leagueoflegends.com' &&
        (url.pathname === '/api/versions.json' || url.pathname.includes('/data/'))) ||
      (url.hostname === 'api.shoma.lol' && url.pathname.startsWith('/cdragon/latest/') && url.pathname.endsWith('.json'))
    )
  },
  new NetworkFirst({
    cacheName: 'shoma-game-data-v1',
    plugins: [
      new ExpirationPlugin({
        maxAgeSeconds: 7 * 24 * 60 * 60,
        maxEntries: 100,
      }),
    ],
  }),
)

registerRoute(
  ({ request, url }) => {
    return request.destination === 'image' && url.hostname === 'api.shoma.lol' && url.pathname.startsWith('/cdragon/latest/')
  },
  new StaleWhileRevalidate({
    cacheName: 'shoma-latest-art-v1',
    plugins: [new ExpirationPlugin({ maxEntries: 1000 })],
  }),
)

registerRoute(
  ({ request, url }) => {
    return (
      request.destination === 'image' &&
      (url.hostname === 'ddragon.leagueoflegends.com' ||
        (url.hostname === 'api.shoma.lol' &&
          url.pathname.startsWith('/cdragon/') &&
          !url.pathname.startsWith('/cdragon/latest/')))
    )
  },
  new CacheFirst({
    cacheName: 'shoma-game-assets-v2',
    plugins: [
      new ExpirationPlugin({
        maxAgeSeconds: 14 * 24 * 60 * 60,
        maxEntries: 1000,
      }),
    ],
  }),
)

function readPush(data: PushMessageData): PushPayload {
  try {
    const payload: unknown = data.json()

    return isPushPayload(payload) ? payload : {}
  } catch {
    return { body: data.text() }
  }
}

self.addEventListener('push', (event) => {
  const payload = event.data && readPush(event.data)

  event.waitUntil(
    self.registration.showNotification(payload?.title ?? "Sho'ma", {
      badge: '/badge-96.png',
      body: payload?.body ?? '',
      icon: payload?.icon ?? '/icon-192.png',
      tag: payload?.tag,
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  event.waitUntil(focusOrOpenWindow(event))
})

async function focusOrOpenWindow({ action, notification }: NotificationEvent): Promise<void> {
  try {
    const windows = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
    const target = windows.find(({ url }) => {
      const page = new URL(url)

      return page.origin === self.location.origin && page.pathname === '/'
    })

    if (target) {
      // Background timers may leave an expired match in the tray until the page wakes up.
      const data: unknown = notification.data
      const expired = isRecord(data) && typeof data.expiresAt === 'number' && data.expiresAt <= Date.now()

      if (isReadyCheckAction(action) && !expired) {
        // eslint-disable-next-line unicorn/require-post-message-target-origin -- WindowClient takes a transfer list, not an origin.
        target.postMessage({ action, type: NOTIFICATION_ACTION })
      }

      await target.focus()

      return
    }
  } catch {
    // The browser refused or the window just closed
  }

  await self.clients.openWindow('/').catch(() => {})
}
