import { beforeEach, expect, test, vi } from 'vitest'
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies'

interface Route {
  handler: unknown
  matches: (context: { request: { destination: string; mode: string }; sameOrigin: boolean; url: URL }) => boolean
}

const { routes, shell } = vi.hoisted(() => {
  const registered: Route[] = []

  return { routes: registered, shell: vi.fn() }
})

vi.mock('workbox-precaching', () => {
  return {
    createHandlerBoundToURL() {
      return shell
    },
    precacheAndRoute: vi.fn(),
  }
})
vi.mock('workbox-routing', () => {
  return {
    registerRoute(matches: Route['matches'], handler: unknown) {
      routes.push({ handler, matches })
    },
  }
})

const skipWaiting = vi.fn(async () => {})
const showNotification = vi.fn(async () => {})
const worker = Object.assign(new EventTarget(), { registration: { showNotification }, skipWaiting })

async function dispatch(type: string, data?: unknown) {
  const work: Promise<unknown>[] = []
  const event = Object.assign(new Event(type), {
    data,
    waitUntil(promise: Promise<unknown>) {
      work.push(promise)
    },
  })

  worker.dispatchEvent(event)
  await Promise.all(work)
}

beforeEach(async () => {
  vi.stubGlobal('self', worker)
  await import('@/pwa-sw')

  return () => {
    vi.unstubAllGlobals()
  }
})

test('waits for explicit activation, ignoring unrelated messages', async () => {
  await dispatch('message', null)
  await dispatch('message', { type: 'UPDATE' })
  expect(skipWaiting).not.toHaveBeenCalled()

  await dispatch('message', { type: 'SKIP_WAITING' })
  expect(skipWaiting).toHaveBeenCalledTimes(1)
})

test('only purges obsolete game caches owned by this app', async () => {
  const remove = vi.fn()

  vi.stubGlobal('caches', {
    delete: remove,
    keys: async () => {
      return ['mimic-game-assets', 'shoma-game-assets-v1', 'shoma-game-data-v1', 'workbox-precache', 'other', 'shoma-settings']
    },
  })
  await dispatch('activate')
  expect(remove.mock.calls).toEqual([['mimic-game-assets'], ['shoma-game-assets-v1']])
})

function route(href: string, destination = 'image') {
  const url = new URL(href, location.origin)
  const request = { destination, mode: destination === 'document' ? 'navigate' : 'cors' }

  return routes.find(({ matches }) => {
    return matches({ request, sameOrigin: url.origin === location.origin, url })
  })?.handler
}

test('only serves the app shell to root navigations, including pairing links', () => {
  expect(route('/', 'document')).toBe(shell)
  expect(route('/?code=123456', 'document')).toBe(shell)
  expect(route('https://other.example/', 'document')).toBeUndefined()
  expect(route('/api/status', 'document')).toBeUndefined()
  expect(route('/assets/foo.js', 'document')).toBeUndefined()
  expect(route('/?code=123456', 'script')).toBeUndefined()
})

test('refreshes versions and latest art but reuses immutable images', () => {
  expect(route('https://ddragon.leagueoflegends.com/api/versions.json', '')).toBeInstanceOf(NetworkFirst)
  expect(route('https://api.shoma.lol/cdragon/latest/foo.png')).toBeInstanceOf(StaleWhileRevalidate)
  expect(route('https://ddragon.leagueoflegends.com/cdn/14.1/img/foo.png')).toBeInstanceOf(CacheFirst)
})

test('shows plain text when a push is not JSON', async () => {
  await dispatch('push', {
    json() {
      throw new SyntaxError('invalid JSON')
    },
    text() {
      return 'Match found'
    },
  })
  expect(showNotification).toHaveBeenCalledWith("Sho'ma", expect.objectContaining({ body: 'Match found' }))
})

test('keeps valid push options and rejects malformed fields', async () => {
  await dispatch('push', {
    json() {
      return { body: 'Your turn', tag: 'turn', title: 'Draft' }
    },
  })
  expect(showNotification).toHaveBeenLastCalledWith('Draft', expect.objectContaining({ body: 'Your turn', tag: 'turn' }))

  await dispatch('push', {
    json() {
      return { title: 123 }
    },
  })
  expect(showNotification).toHaveBeenLastCalledWith("Sho'ma", expect.objectContaining({ body: '' }))
})
