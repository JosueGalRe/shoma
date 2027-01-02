import { type Accessor, createSignal, onCleanup, untrack } from 'solid-js'

import { createLogger } from '@/core/logger'

import { watchRegistration } from './watch-registration'

const log = createLogger('pwa')
const ACTIVATION_TIMEOUT = 10_000
const INSTALL_SETTLE_TIMEOUT = 10_000
const PRELOAD_RETRY = 'shoma:preload-reload'

export type UpdateCheckOutcome = 'available' | 'error' | 'unavailable' | 'up-to-date'

function canRetryPreload() {
  try {
    if (sessionStorage.getItem(PRELOAD_RETRY)) {
      return false
    }

    sessionStorage.setItem(PRELOAD_RETRY, '1')

    return true
  } catch {
    // Without a persistent guard a broken deployment would reload forever.
    return false
  }
}

function waitForInstallToSettle(worker: ServiceWorker): Promise<void> {
  if (worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      worker.removeEventListener('statechange', handleChange)
      resolve()
    }

    const handleChange = () => {
      if (worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') {
        finish()
      }
    }

    const timer = setTimeout(finish, INSTALL_SETTLE_TIMEOUT)

    worker.addEventListener('statechange', handleChange)
  })
}

export function usePwaUpdate(
  safe: Accessor<boolean>,
  reload = () => {
    return globalThis.location.reload()
  },
) {
  const [available, setAvailable] = createSignal(false)
  const [checking, setChecking] = createSignal(false)
  const [updating, setUpdating] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const [loadError, setLoadError] = createSignal(false)
  const preloadErrors = new WeakSet<object>()
  let registration: ServiceWorkerRegistration | undefined
  let watcher: ReturnType<typeof watchRegistration> | undefined
  let offered: ServiceWorker | null = null
  let dismissed: ServiceWorker | null = null
  let requested: ServiceWorker | null = null
  let forcedActivation = false
  let timeout: ReturnType<typeof setTimeout> | undefined
  let reloading = false

  function disarm() {
    clearTimeout(timeout)
    requested?.removeEventListener('statechange', activated)
    requested = null
    forcedActivation = false
    setUpdating(false)
  }

  function refresh(force = false) {
    if (!reloading && (force || untrack(safe))) {
      reloading = true
      reload()
    }
  }

  function isCurrent(worker: ServiceWorker) {
    const { controller } = navigator.serviceWorker

    // A document open since first install is still uncontrolled until its first navigation.
    return controller === worker || (!controller && registration?.active === worker && worker.state === 'activated')
  }

  function activated() {
    if (requested && isCurrent(requested)) {
      const force = forcedActivation

      disarm()
      refresh(force)
    }
  }

  function failedActivation() {
    disarm()
    setFailed(true)
  }

  function offerWaiting(worker: ServiceWorker) {
    disarm()
    dismissed = null
    offered = worker
    setFailed(false)
    setAvailable(true)
  }

  function update(force = false) {
    if (requested || reloading || (!force && !untrack(safe))) {
      return
    }

    if (!offered) {
      if (untrack(loadError)) {
        refresh(force)
      }

      return
    }

    if (isCurrent(offered)) {
      refresh(force)

      return
    }

    if (registration?.waiting !== offered) {
      failedActivation()
      void watcher?.check()

      return
    }

    setFailed(false)
    setUpdating(true)
    requested = offered
    forcedActivation = force
    requested.addEventListener('statechange', activated)
    timeout = setTimeout(failedActivation, ACTIVATION_TIMEOUT)

    try {
      // eslint-disable-next-line unicorn/require-post-message-target-origin -- ServiceWorker has no targetOrigin argument.
      requested.postMessage({ type: 'SKIP_WAITING' })
    } catch {
      log.error('Could not activate the waiting service worker')
      failedActivation()
    }
  }

  async function checkForUpdates(): Promise<UpdateCheckOutcome> {
    if (!watcher) {
      return 'unavailable'
    }

    if (untrack(checking)) {
      return untrack(available) ? 'available' : 'up-to-date'
    }

    setChecking(true)

    try {
      const result = await watcher.check(true)
      const current = result.registration ?? registration

      if (current) {
        registration = current
      }

      if (!result.ok) {
        return 'error'
      }

      if (current?.installing) {
        await waitForInstallToSettle(current.installing)
      }

      if (current?.active && current.waiting) {
        offerWaiting(current.waiting)

        return 'available'
      }

      return untrack(available) ? 'available' : 'up-to-date'
    } finally {
      setChecking(false)
    }
  }

  function dismiss() {
    if (!requested) {
      dismissed = offered
      setAvailable(false)
    }
  }

  function preloadFailed(error: unknown) {
    log.error('Could not preload an app screen')

    if (typeof error === 'object' && error !== null) {
      preloadErrors.add(error)
    }

    setLoadError(true)
    setAvailable(true)
  }

  function preloadError(event: Event) {
    if (!dismissed && !requested && navigator.onLine && untrack(safe) && canRetryPreload()) {
      event.preventDefault()
      refresh()

      return
    }

    preloadFailed('payload' in event ? event.payload : undefined)
  }

  function isPreloadError(error: unknown) {
    // A failed warmup must not turn an unrelated render error into a retry button.
    return reloading || (typeof error === 'object' && error !== null && preloadErrors.has(error))
  }

  globalThis.addEventListener('vite:preloadError', preloadError)

  onCleanup(() => {
    globalThis.removeEventListener('vite:preloadError', preloadError)
  })

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', activated)

    watcher = watchRegistration((current) => {
      registration = current

      const { active, waiting } = current

      if (active && waiting && waiting !== offered && waiting !== dismissed) {
        offerWaiting(waiting)
      }
    })

    onCleanup(() => {
      watcher?.stop()
      navigator.serviceWorker.removeEventListener('controllerchange', activated)
      clearTimeout(timeout)
      requested?.removeEventListener('statechange', activated)
    })
  }

  function needsRefresh() {
    return available() && safe()
  }

  return {
    available,
    checkForUpdates,
    checking,
    dismiss,
    failed,
    isPreloadError,
    loadError,
    needsRefresh,
    preloadFailed,
    update,
    updating,
  }
}

export type PwaUpdateController = ReturnType<typeof usePwaUpdate>
