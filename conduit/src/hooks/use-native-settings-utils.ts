const DISMISSED_VERSION = 'conduit-dismissed-version'

interface NativeSettings {
  emit: (event: string, payload: unknown) => Promise<void>
  listen: (event: string, handler: (event: { payload: unknown }) => void) => Promise<() => void>
  setLanguage: (language: string) => void
  storage: Pick<Storage, 'getItem' | 'setItem'>
}

/** What a check found. The app only takes an answer to its last check, so it goes back as it came. */
interface FoundUpdate {
  check: number
  version: string
}

const isFoundUpdate = (payload: unknown): payload is FoundUpdate => {
  return typeof payload === 'object' && payload !== null && 'check' in payload && 'version' in payload
}

/** What `followNativeSettings` listens for */
export const NATIVE_SETTINGS_EVENTS = ['set-language', 'update-found', 'dismiss-update']

/** Keeps what the native window can't: the language, and the version of the update the user left for later */
export const followNativeSettings = async ({ emit, listen, setLanguage, storage }: NativeSettings) => {
  const storeLanguage = async (language: string) => {
    setLanguage(language)

    // It may be the one already here, which React doesn't share again, and the native window may have missed it
    await emit('language-changed', language)
  }

  const answerUpdate = async (found: unknown) => {
    if (!isFoundUpdate(found)) {
      throw new TypeError('unexpected update-found payload')
    }

    if (storage.getItem(DISMISSED_VERSION) !== found.version) {
      await emit('update-wanted', found)
    }
  }

  const unlisteners = await Promise.all([
    listen('set-language', ({ payload }) => {
      storeLanguage(String(payload)).catch((error) => {
        console.error('failed to store the language:', error)
      })
    }),
    listen('update-found', ({ payload }) => {
      answerUpdate(payload).catch((error) => {
        console.error('failed to answer for an update:', error)
      })
    }),
    listen('dismiss-update', ({ payload }) => {
      storage.setItem(DISMISSED_VERSION, String(payload))
    }),
  ])

  return () => {
    for (const unlisten of unlisteners) {
      unlisten()
    }
  }
}
