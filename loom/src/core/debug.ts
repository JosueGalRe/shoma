import { type Accessor, createSignal } from 'solid-js'

// Debug mode is diagnostic infrastructure, not a user preference; keep this
// LocalStorage flag independent from the persisted settings-store.
const STORAGE_KEY = 'shoma-debug'

function readDebugFlag(): boolean {
  if (typeof globalThis === 'undefined') {
    return false
  }

  try {
    const url = new URL(globalThis.location.href)

    if (url.searchParams.has('debug')) {
      const value = url.searchParams.get('debug')

      return value !== 'false' && value !== '0'
    }

    return globalThis.localStorage.getItem(STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

const isDebugMode = readDebugFlag()

function setDebugMode(enabled: boolean): void {
  if (typeof globalThis === 'undefined') {
    return
  }

  globalThis.localStorage.setItem(STORAGE_KEY, String(enabled))
}

export function useDebugMode(): [Accessor<boolean>, () => void] {
  const [enabled, setEnabled] = createSignal(isDebugMode)

  const toggle = () => {
    const next = !enabled()

    setEnabled(next)
    setDebugMode(next)
    globalThis.location.reload()
  }

  return [enabled, toggle]
}

export function debugLog(...args: unknown[]): void {
  if (isDebugMode) {
    console.log(...args)
  }
}

export function debugError(...args: unknown[]): void {
  if (isDebugMode) {
    console.error(...args)
  }
}
