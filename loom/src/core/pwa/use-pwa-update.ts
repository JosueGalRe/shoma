import { type Accessor, createSignal, onSettled } from 'solid-js'

import { readLegacyLocalStorageValue } from '@/core/state/create-persisted-store'

const LAST_SEEN_COMMIT_KEY = 'shoma:last-seen-commit'

export interface UsePwaUpdateResult {
  needsRefresh: Accessor<boolean>
  update: () => void
  dismiss: () => void
}

export function usePwaUpdate(): UsePwaUpdateResult {
  const [needsRefresh, setNeedsRefresh] = createSignal(false)
  let updateSW: (() => Promise<void>) | undefined

  onSettled(() => {
    let cancelled = false

    async function register(): Promise<void> {
      if (!('serviceWorker' in navigator)) {
        return
      }

      const { registerSW } = await import('virtual:pwa-register')

      if (cancelled) {
        return
      }

      updateSW = registerSW({
        onNeedRefresh() {
          if (cancelled) {
            return
          }

          const lastSeen = readLegacyLocalStorageValue(LAST_SEEN_COMMIT_KEY)
          const currentCommit = __GIT_COMMIT_SHORT__

          if (lastSeen !== currentCommit) {
            setNeedsRefresh(true)
          }
        },
        onOfflineReady() {
          // No-op: we don't show an offline-ready prompt
        },
      })
    }

    void register()

    return () => {
      cancelled = true
    }
  })

  const update = () => {
    try {
      globalThis.localStorage.setItem(LAST_SEEN_COMMIT_KEY, __GIT_COMMIT_SHORT__)
    } catch {
      // Ignore localStorage errors
    }

    void updateSW?.()
  }

  const dismiss = () => {
    try {
      globalThis.localStorage.setItem(LAST_SEEN_COMMIT_KEY, __GIT_COMMIT_SHORT__)
    } catch {
      // Ignore localStorage errors
    }

    setNeedsRefresh(false)
  }

  return { dismiss, needsRefresh, update }
}
