import type { UpdateCheck } from '../app-types'
import type { UpdateCheckOptions } from './use-updater-utils'

// Under the 35 s the native window waits for the answer (`native/settings.rs`)
const CHECK_TIMEOUT_MS = 30_000

interface NativeSettings {
  /** Gives null when a newer check started meanwhile */
  checkUpdate: (options: UpdateCheckOptions) => Promise<UpdateCheck | null>
  emit: (event: string, payload: unknown) => Promise<void>
  listen: (event: string, handler: (event: { payload: unknown }) => void) => Promise<() => void>
  setLanguage: (language: string) => void
  showUpdate: () => Promise<void>
}

/** Does what the native window's settings ask for and only this window can: storing the language and finding updates */
export const followNativeSettings = async ({ checkUpdate, emit, listen, setLanguage, showUpdate }: NativeSettings) => {
  const answerCheck = async (attempt: unknown) => {
    const result = await checkUpdate({ timeout: CHECK_TIMEOUT_MS })

    if (!result) {
      return
    }

    await emit('update-checked', { ...result, attempt })

    if (result.version !== null) {
      await showUpdate()
    }
  }

  const storeLanguage = async (language: string) => {
    setLanguage(language)

    // It may be the one already here, which React doesn't share again, and the native window may have missed it
    await emit('language-changed', language)
  }

  const unlisteners = await Promise.all([
    listen('set-language', ({ payload }) => {
      storeLanguage(String(payload)).catch((error) => {
        console.error('failed to store the language:', error)
      })
    }),
    listen('check-update', ({ payload }) => {
      answerCheck(payload).catch((error) => {
        console.error('failed to answer a check for updates:', error)
      })
    }),
  ])

  return () => {
    for (const unlisten of unlisteners) {
      unlisten()
    }
  }
}
