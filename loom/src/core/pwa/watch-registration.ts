import { createLogger } from '@/core/logger'

const log = createLogger('pwa')
const CHECK_INTERVAL = 15 * 60_000
const CHECK_THROTTLE = 60_000

export interface WatchCheckResult {
  readonly ok: boolean
  readonly registration: ServiceWorkerRegistration | undefined
}

export function watchRegistration(onChange: (registration: ServiceWorkerRegistration) => void) {
  const controller = new AbortController()
  const { signal } = controller
  let current: ServiceWorkerRegistration | undefined
  let installing: ServiceWorker | null = null
  let checking = false
  let lastCheck = -Infinity

  function sync() {
    if (!current || signal.aborted) {
      return
    }

    const { installing: next } = current

    if (installing !== next) {
      installing?.removeEventListener('statechange', sync)
      installing = next
      installing?.addEventListener('statechange', sync)
    }

    onChange(current)
  }

  async function check(force = false): Promise<WatchCheckResult> {
    if (checking || (!force && Date.now() - lastCheck < CHECK_THROTTLE)) {
      return { ok: true, registration: current }
    }

    checking = true

    try {
      if (current) {
        lastCheck = Date.now()
        await current.update()
      } else {
        current = await navigator.serviceWorker.register('/pwa-sw.js')
        current.addEventListener('updatefound', sync, { signal })

        if (force) {
          lastCheck = Date.now()
          await current.update()
        }
      }

      sync()

      return { ok: true, registration: current }
    } catch {
      log.warn('Service worker update check failed')

      return { ok: false, registration: current }
    } finally {
      checking = false
    }
  }

  function resume() {
    if (document.visibilityState === 'visible') {
      void check()
    }
  }

  function handleOnline() {
    void check()
  }

  document.addEventListener('visibilitychange', resume, { signal })
  globalThis.addEventListener('online', handleOnline, { signal })

  const timer = setInterval(resume, CHECK_INTERVAL)

  void check()

  function stop() {
    controller.abort()
    installing?.removeEventListener('statechange', sync)
    clearInterval(timer)
  }

  return { check, stop }
}
