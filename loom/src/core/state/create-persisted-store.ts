import { isRecord } from '@/lib/type-guards'

import { createSolidStore, type SolidStore, type StoreCreator } from './create-solid-store'

type PersistedStoreStorage = 'localStorage' | 'sessionStorage'

type PersistedState<T> = Partial<T>
type PersistedMigration<T> = (persistedState: unknown, version: number) => PersistedState<T>

const MIGRATION_FLAG = 'shoma:migrated'

interface PersistedEnvelope {
  state: unknown
  version: number
}

export interface PersistedStoreOptions<T extends object> {
  name: `shoma:${string}`
  version: number
  partialize: (state: T) => PersistedState<T>
  storage?: PersistedStoreStorage
  migrate: PersistedMigration<T>
}

export interface SolidPersistedStore<T extends object> extends SolidStore<T> {
  persist: {
    getOptions: () => { name: `shoma:${string}` }
    rehydrate: () => void
    save: () => void
  }
}

function runStorageMigration(): void {
  if (!hasLocalStorage()) {
    return
  }

  if (globalThis.localStorage.getItem(MIGRATION_FLAG) === 'true') {
    return
  }

  const keysToMigrate: string[] = []

  for (let i = 0; i < globalThis.localStorage.length; i++) {
    const key = globalThis.localStorage.key(i)

    if (key && (key.startsWith('mimic:') || key === 'mimic-debug')) {
      keysToMigrate.push(key)
    }
  }

  for (const oldKey of keysToMigrate) {
    const newKey = oldKey === 'mimic-debug' ? 'shoma-debug' : oldKey.replace(/^mimic:/, 'shoma:')
    const value = globalThis.localStorage.getItem(oldKey)

    if (value !== null) {
      globalThis.localStorage.setItem(newKey, value)
    }

    globalThis.localStorage.removeItem(oldKey)
  }

  globalThis.localStorage.setItem(MIGRATION_FLAG, 'true')
}

export function hasLocalStorage(): boolean {
  try {
    return (
      typeof globalThis.localStorage !== 'undefined' &&
      typeof globalThis.localStorage.getItem === 'function' &&
      typeof globalThis.localStorage.setItem === 'function' &&
      typeof globalThis.localStorage.removeItem === 'function'
    )
  } catch {
    return false
  }
}

export function hasSessionStorage(): boolean {
  try {
    return (
      typeof globalThis.sessionStorage !== 'undefined' &&
      typeof globalThis.sessionStorage.getItem === 'function' &&
      typeof globalThis.sessionStorage.setItem === 'function' &&
      typeof globalThis.sessionStorage.removeItem === 'function'
    )
  } catch {
    return false
  }
}

export function readLegacyLocalStorageValue(key: string): string | null {
  try {
    return hasLocalStorage() ? globalThis.localStorage.getItem(key) : null
  } catch {
    return null
  }
}

export function readLegacySessionStorageValue(key: string): string | null {
  try {
    return hasSessionStorage() ? globalThis.sessionStorage.getItem(key) : null
  } catch {
    return null
  }
}

function resolveStorage(kind: PersistedStoreStorage): Storage | null {
  try {
    if (kind === 'sessionStorage') {
      return hasSessionStorage() ? globalThis.sessionStorage : null
    }

    return hasLocalStorage() ? globalThis.localStorage : null
  } catch {
    return null
  }
}

function parseEnvelope(raw: string): PersistedEnvelope | null {
  try {
    const parsed: unknown = JSON.parse(raw)

    if (!isRecord(parsed) || !('state' in parsed)) {
      return null
    }

    return {
      state: parsed.state,
      version: typeof parsed.version === 'number' ? parsed.version : 0,
    }
  } catch {
    return null
  }
}

type HydratedResult<T> =
  | { kind: 'empty' }
  | { kind: 'migrated'; state: PersistedState<T> }
  | { kind: 'raw'; state: Record<string, unknown> }

function readHydratedState<T extends object>(storage: Storage | null, options: PersistedStoreOptions<T>): HydratedResult<T> {
  if (!storage) {
    return { kind: 'empty' }
  }

  let raw: string | null

  try {
    raw = storage.getItem(options.name)
  } catch {
    return { kind: 'empty' }
  }

  if (raw === null) {
    return { kind: 'migrated', state: options.migrate(undefined, 0) }
  }

  const envelope = parseEnvelope(raw)

  if (!envelope) {
    return { kind: 'migrated', state: options.migrate(undefined, 0) }
  }

  if (envelope.version !== options.version) {
    return { kind: 'migrated', state: options.migrate(envelope.state, envelope.version) }
  }

  return isRecord(envelope.state) ? { kind: 'raw', state: envelope.state } : { kind: 'empty' }
}

function mergeHydratedIntoBase<T extends object>(base: T, hydrated: HydratedResult<T>): T {
  if (hydrated.kind === 'empty') {
    return base
  }

  if (hydrated.kind === 'migrated') {
    return { ...base, ...hydrated.state }
  }

  const merged = { ...base }

  for (const [key, value] of Object.entries(hydrated.state)) {
    if (key in base && typeof Reflect.get(base, key) !== 'function') {
      Reflect.set(merged, key, value)
    }
  }

  return merged
}

function writePersistedState<T extends object>(storage: Storage | null, options: PersistedStoreOptions<T>, state: T): void {
  if (!storage) {
    return
  }

  try {
    const payload = JSON.stringify({
      state: options.partialize(state),
      version: options.version,
    })

    storage.setItem(options.name, payload)
  } catch {
    // Ignore storage write errors (private browsing / quota)
  }
}

export function createPersistedStore<T extends object>(
  creator: StoreCreator<T>,
  options: PersistedStoreOptions<T>,
): SolidPersistedStore<T> {
  const storageKind = options.storage ?? 'localStorage'
  const storage = resolveStorage(storageKind)
  const initialHydrated = readHydratedState(storage, options)

  const store = createSolidStore<T>(
    (set, get) => {
      return mergeHydratedIntoBase(creator(set, get), initialHydrated)
    },
    {
      onAfterSet(state) {
        writePersistedState(resolveStorage(storageKind), options, state)
      },
    },
  )

  // If the stored entry had an older version, write the migrated snapshot back immediately
  if (storage) {
    try {
      const raw = storage.getItem(options.name)
      const envelope = raw !== null ? parseEnvelope(raw) : null

      if (envelope && envelope.version !== options.version) {
        writePersistedState(storage, options, store.getState())
      }
    } catch {
      // Ignore storage read errors
    }
  }

  const persist = {
    getOptions() {
      return { name: options.name }
    },
    rehydrate() {
      const currentStorage = resolveStorage(storageKind)
      const hydrated = readHydratedState(currentStorage, options)

      if (hydrated.kind === 'migrated') {
        store.setState(hydrated.state)
      } else if (hydrated.kind === 'raw') {
        store.setState((current) => {
          return mergeHydratedIntoBase(current, hydrated)
        })
      }
    },
    save() {
      writePersistedState(resolveStorage(storageKind), options, store.getState())
    },
  }

  return Object.assign(store, { persist })
}

interface RereadableStore {
  persist?: {
    getOptions: () => { name?: string }
    rehydrate: () => void
  }
}

// Takes what another tab saved since this one loaded, so a write that drops one entry doesn't bring back or lose others.
// With nothing to read, the store keeps what it has in memory. localStorage only, and synchronous with it
export function rereadPersistedStore({ persist: persistence }: RereadableStore): void {
  const name = persistence?.getOptions().name

  if (name && readLegacyLocalStorageValue(name) !== null) {
    persistence?.rehydrate()
  }
}

// Run one-time storage migration from old mimic: prefix to shoma: prefix
runStorageMigration()
