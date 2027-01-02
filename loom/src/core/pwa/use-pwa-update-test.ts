import { createRoot, createSignal, flush } from 'solid-js'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { useDebugMode } from '@/core/debug'
import { clearLogs, formatLogs } from '@/core/logger'

import { usePwaUpdate } from './use-pwa-update'

class Worker extends EventTarget {
  postMessage = vi.fn()
  state = 'installed'

  change(state: string) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}

class Registration extends EventTarget {
  active: Worker | null = new Worker()
  installing: Worker | null = null
  waiting: Worker | null = null
  update = vi.fn(async () => {})

  install(worker: Worker) {
    this.installing = worker
    this.dispatchEvent(new Event('updatefound'))
    this.installing = null
    this.waiting = worker
    worker.change('installed')
  }
}

let registration: Registration
let serviceWorker: ReturnType<typeof createContainer>
const disposers: (() => void)[] = []

function createContainer() {
  return Object.assign(new EventTarget(), {
    controller: registration.active,
    register: vi.fn(async () => {
      return registration
    }),
  })
}

function activate(worker: Worker) {
  registration.waiting = null
  registration.active = worker
  serviceWorker.controller = worker
  serviceWorker.dispatchEvent(new Event('controllerchange'))
  worker.change('activated')
  flush()
}

async function mount() {
  const reload = vi.fn()
  const result = createRoot((dispose) => {
    disposers.push(dispose)

    const [safe, setSafe] = createSignal(true)

    return { ...usePwaUpdate(safe, reload), dispose, reload, setSafe }
  })

  flush()
  await Promise.resolve()
  flush()

  return result
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('PROD', true)
  registration = new Registration()
  serviceWorker = createContainer()
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker })
})

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose()
  }

  Reflect.deleteProperty(navigator, 'serviceWorker')
  sessionStorage.clear()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('first install and external activation never prompt or reload an aged tab', async () => {
  registration.active = null
  serviceWorker.controller = null

  const tab = await mount()
  const worker = new Worker()

  registration.install(worker)
  flush()
  expect(tab.needsRefresh()).toBe(false)
  tab.update()
  activate(worker)
  vi.advanceTimersByTime(65_000)
  activate(new Worker())
  expect(tab.reload).not.toHaveBeenCalled()
})

test('only the accepting tab reloads once, for its own worker', async () => {
  const worker = new Worker()

  registration.waiting = worker

  const first = await mount()
  const second = await mount()

  expect(first.needsRefresh()).toBe(true)
  second.dismiss()
  first.update()
  first.update()
  flush()
  expect(first.updating()).toBe(true)
  expect(worker.postMessage.mock.calls).toEqual([[{ type: 'SKIP_WAITING' }]])
  serviceWorker.dispatchEvent(new Event('controllerchange'))
  expect(first.reload).not.toHaveBeenCalled()
  activate(worker)
  serviceWorker.dispatchEvent(new Event('controllerchange'))
  expect(first.reload).toHaveBeenCalledTimes(1)
  expect(second.reload).not.toHaveBeenCalled()
  expect(second.needsRefresh()).toBe(false)
  expect(localStorage.getItem('shoma:last-seen-commit')).toBeNull()
})

test('Later ignores the same worker but a replacement can prompt', async () => {
  const tab = await mount()
  const worker = new Worker()

  registration.install(worker)
  flush()
  expect(tab.needsRefresh()).toBe(true)
  tab.dismiss()
  worker.change('installed')
  flush()
  expect(tab.needsRefresh()).toBe(false)
  registration.install(new Worker())
  flush()
  expect(tab.needsRefresh()).toBe(true)
})

test('defers a waiting update and rejects stale taps until idle', async () => {
  const tab = await mount()
  const worker = new Worker()

  tab.setSafe(false)
  registration.install(worker)
  flush()
  expect(tab.needsRefresh()).toBe(false)
  tab.update()
  expect(worker.postMessage).not.toHaveBeenCalled()
  tab.setSafe(true)
  flush()
  expect(tab.needsRefresh()).toBe(true)
})

test('an uncontrolled first page can accept a later waiting worker', async () => {
  serviceWorker.controller = null

  const tab = await mount()
  const worker = new Worker()

  registration.install(worker)
  tab.update()
  registration.active = worker
  registration.waiting = null
  worker.change('activated')
  expect(tab.reload).toHaveBeenCalledTimes(1)
})

test('disposing while activation is pending detaches every reload path', async () => {
  const tab = await mount()
  const worker = new Worker()

  registration.install(worker)
  tab.update()
  tab.dispose()
  activate(worker)
  dispatchEvent(new Event('vite:preloadError'))
  expect(tab.reload).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

test('a session starting during activation prevents reload until another explicit tap', async () => {
  const tab = await mount()
  const worker = new Worker()

  registration.install(worker)
  tab.update()
  tab.setSafe(false)
  flush()
  activate(worker)
  expect(tab.needsRefresh()).toBe(false)
  expect(tab.reload).not.toHaveBeenCalled()
  tab.setSafe(true)
  flush()
  expect(tab.needsRefresh()).toBe(true)
  tab.update()
  expect(tab.reload).toHaveBeenCalledTimes(1)
})

test('times out and disarms a late controller change, allowing an explicit retry', async () => {
  const tab = await mount()
  const worker = new Worker()

  registration.install(worker)
  tab.update()
  vi.advanceTimersByTime(15_000)
  flush()
  expect(tab.updating()).toBe(false)
  expect(tab.failed()).toBe(true)
  activate(worker)
  expect(tab.reload).not.toHaveBeenCalled()
  tab.update()
  expect(tab.reload).toHaveBeenCalledTimes(1)
})

test('missing worker and postMessage failure leave retry available', async () => {
  const worker = new Worker()

  registration.waiting = worker

  const tab = await mount()

  registration.waiting = null
  tab.update()
  flush()
  expect(tab.failed()).toBe(true)
  expect(tab.reload).not.toHaveBeenCalled()

  const replacement = new Worker()

  registration.install(replacement)

  replacement.postMessage.mockImplementationOnce(() => {
    throw new DOMException('redundant')
  })

  tab.update()
  flush()
  expect(tab.failed()).toBe(true)
  expect(tab.updating()).toBe(false)
  tab.update()
  flush()
  expect(tab.updating()).toBe(true)
})

test('retries a registration failure and throttles checks across resume and online events', async () => {
  serviceWorker.register.mockRejectedValueOnce(new TypeError('offline'))

  const tab = await mount()
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')

  document.dispatchEvent(new Event('visibilitychange'))
  expect(serviceWorker.register).toHaveBeenCalledTimes(1)
  visibility.mockReturnValue('visible')
  dispatchEvent(new Event('online'))
  await Promise.resolve()
  expect(serviceWorker.register).toHaveBeenCalledTimes(2)
  registration.update.mockRejectedValueOnce(new TypeError('offline'))
  document.dispatchEvent(new Event('visibilitychange'))
  dispatchEvent(new Event('online'))
  expect(registration.update).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(60_001)
  dispatchEvent(new Event('online'))
  expect(registration.update).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(60 * 60_000)
  expect(registration.update.mock.calls.length).toBeGreaterThan(2)
  tab.dispose()
  registration.update.mockClear()
  vi.advanceTimersByTime(60 * 60_000)
  dispatchEvent(new Event('online'))
  document.dispatchEvent(new Event('visibilitychange'))
  expect(registration.update).not.toHaveBeenCalled()
})

test('preload failures reload once per tab session, including across remounts', async () => {
  const tab = await mount()
  const event = new Event('vite:preloadError', { cancelable: true })

  dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  expect(tab.reload).toHaveBeenCalledTimes(1)
  tab.dispose()

  const next = await mount()

  dispatchEvent(new Event('vite:preloadError'))
  expect(next.reload).not.toHaveBeenCalled()
})

test('records preload failures without exposing the failed URL', async () => {
  const tab = await mount()
  const [, toggleDebug] = useDebugMode()
  const payload = new TypeError('https://example.org/screen.js?token=private-value')
  const output = vi.spyOn(console, 'error').mockReturnValue(undefined)

  toggleDebug()

  try {
    tab.preloadFailed(payload)

    expect(tab.isPreloadError(payload)).toBe(true)
    expect(formatLogs()).toContain('pwa')
    expect(formatLogs()).not.toContain('private-value')
    expect(output.mock.calls.flat().join(' ')).not.toContain('private-value')
  } finally {
    toggleDebug()
    clearLogs()
  }
})

test('never reloads on a preload error while busy or without a persistent loop guard', async () => {
  const tab = await mount()
  const payload = new TypeError('Failed to fetch a screen')

  tab.setSafe(false)
  flush()
  dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload }))
  flush()
  expect(tab.needsRefresh()).toBe(false)
  expect(tab.isPreloadError(payload)).toBe(true)
  expect(tab.isPreloadError(new TypeError('Other failure'))).toBe(false)
  expect(tab.reload).not.toHaveBeenCalled()
  tab.setSafe(true)
  flush()
  expect(tab.needsRefresh()).toBe(true)
  expect(tab.reload).not.toHaveBeenCalled()

  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('blocked')
  })

  dispatchEvent(new Event('vite:preloadError'))
  expect(tab.reload).not.toHaveBeenCalled()
})

test('manual checkForUpdates bypasses throttle, settles installing workers, and re-offers dismissed updates', async () => {
  const tab = await mount()

  expect(await tab.checkForUpdates()).toBe('up-to-date')
  expect(registration.update).toHaveBeenCalledTimes(1)

  // Immediate second manual check still forces registration.update() despite the 60s background throttle
  const installing = new Worker()

  installing.state = 'installing'

  registration.update.mockImplementationOnce(async () => {
    registration.installing = installing
    registration.dispatchEvent(new Event('updatefound'))
  })

  const pendingCheck = tab.checkForUpdates()

  await Promise.resolve()
  expect(tab.checking()).toBe(true)

  registration.installing = null
  registration.waiting = installing
  installing.change('installed')

  expect(await pendingCheck).toBe('available')
  expect(tab.checking()).toBe(false)
  expect(tab.available()).toBe(true)

  // Dismissing the banner still lets a manual check re-offer the waiting worker
  tab.dismiss()
  flush()
  expect(tab.available()).toBe(false)
  expect(await tab.checkForUpdates()).toBe('available')
  expect(tab.available()).toBe(true)

  // Forced update reloads even when automatic update safety is busy
  tab.setSafe(false)
  flush()
  tab.update(true)
  activate(installing)
  expect(tab.reload).toHaveBeenCalledTimes(1)
})

test('manual checkForUpdates reports error on failed check and unavailable outside production', async () => {
  const tab = await mount()

  registration.update.mockRejectedValueOnce(new TypeError('offline'))
  expect(await tab.checkForUpdates()).toBe('error')
  expect(tab.checking()).toBe(false)

  vi.stubEnv('PROD', false)

  const devTab = await mount()

  expect(await devTab.checkForUpdates()).toBe('unavailable')
})
