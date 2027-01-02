import { type Accessor, createSignal, flush, untrack } from 'solid-js'

// Debug mode is diagnostic infrastructure, not a user preference; keep this
// LocalStorage flag independent from the persisted settings-store.
const STORAGE_KEY = 'shoma-debug'

function debugOverride(url: URL): boolean | null {
  const value = url.searchParams.get('debug')

  return value === null ? null : value !== 'false' && value !== '0'
}

function readDebugFlag(): boolean {
  try {
    return debugOverride(new URL(globalThis.location.href)) ?? globalThis.localStorage.getItem(STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

const [enabled, setEnabled] = createSignal(readDebugFlag())

function toggleDebugMode(checked?: boolean): void {
  const current = untrack(enabled)
  const next = checked ?? !current

  if (next === current) {
    return
  }

  setEnabled(next)
  // Logs in this same event must see the new flag before Solid's next microtask.
  flush()

  try {
    const url = new URL(globalThis.location.href)
    const override = debugOverride(url)

    if (override !== null && override !== next) {
      url.searchParams.delete('debug')
      globalThis.history.replaceState(globalThis.history.state, '', url)
    }
  } catch {
    // Restricted history must not prevent saving the switch.
  }

  try {
    globalThis.localStorage.setItem(STORAGE_KEY, String(next))
  } catch {
    // Keep the switch usable for this session when browser storage is blocked or full.
  }
}

export function useDebugMode(): [Accessor<boolean>, typeof toggleDebugMode] {
  return [enabled, toggleDebugMode]
}

export function isDebugEnabled(): boolean {
  return untrack(enabled)
}
