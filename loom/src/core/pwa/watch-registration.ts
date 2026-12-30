import { debugError } from '@/core/debug'

const CHECK_INTERVAL = 60 * 60_000
const CHECK_THROTTLE = 60_000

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

  async function check() {
    if (checking || Date.now() - lastCheck < CHECK_THROTTLE) {
      return
    }

    checking = true

    try {
      if (current) {
        lastCheck = Date.now()
        await current.update()
      } else {
        current = await navigator.serviceWorker.register('/pwa-sw.js')
        current.addEventListener('updatefound', sync, { signal })
      }

      sync()
    } catch (error) {
      debugError('Service worker update check failed', error)
    } finally {
      checking = false
    }
  }

  function resume() {
    if (document.visibilityState === 'visible') {
      void check()
    }
  }

  document.addEventListener('visibilitychange', resume, { signal })
  globalThis.addEventListener('online', check, { signal })

  const timer = setInterval(resume, CHECK_INTERVAL)

  void check()

  function stop() {
    controller.abort()
    installing?.removeEventListener('statechange', sync)
    clearInterval(timer)
  }

  return { check, stop }
}
