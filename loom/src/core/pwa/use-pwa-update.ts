import { type Accessor, createSignal, onCleanup, untrack } from 'solid-js'

import { debugError } from '@/core/debug'

import { watchRegistration } from './watch-registration'

const ACTIVATION_TIMEOUT = 10_000
const PRELOAD_RETRY = 'shoma:preload-reload'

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

export function usePwaUpdate(
  safe: Accessor<boolean>,
  reload = () => {
    return globalThis.location.reload()
  },
) {
  const [available, setAvailable] = createSignal(false)
  const [updating, setUpdating] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const [loadError, setLoadError] = createSignal(false)
  const preloadErrors = new WeakSet<object>()
  let registration: ServiceWorkerRegistration | undefined
  let watcher: ReturnType<typeof watchRegistration> | undefined
  let offered: ServiceWorker | null = null
  let dismissed: ServiceWorker | null = null
  let requested: ServiceWorker | null = null
  let timeout: ReturnType<typeof setTimeout> | undefined
  let reloading = false

  function disarm() {
    clearTimeout(timeout)
    requested?.removeEventListener('statechange', activated)
    requested = null
    setUpdating(false)
  }

  function refresh() {
    if (!reloading && untrack(safe)) {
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
      disarm()
      refresh()
    }
  }

  function failedActivation() {
    disarm()
    setFailed(true)
  }

  function update() {
    if (requested || reloading || !untrack(safe)) {
      return
    }

    if (!offered) {
      if (untrack(loadError)) {
        refresh()
      }

      return
    }

    if (isCurrent(offered)) {
      refresh()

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
    requested.addEventListener('statechange', activated)
    timeout = setTimeout(failedActivation, ACTIVATION_TIMEOUT)

    try {
      // eslint-disable-next-line unicorn/require-post-message-target-origin -- ServiceWorker has no targetOrigin argument.
      requested.postMessage({ type: 'SKIP_WAITING' })
    } catch (error) {
      debugError('Could not activate the waiting service worker', error)
      failedActivation()
    }
  }

  function dismiss() {
    if (!requested) {
      dismissed = offered
      setAvailable(false)
    }
  }

  function preloadFailed(error: unknown) {
    debugError('Could not preload an app screen', error)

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
        disarm()
        offered = waiting
        setFailed(false)
        setAvailable(true)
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

  return { dismiss, failed, isPreloadError, loadError, needsRefresh, preloadFailed, update, updating }
}
