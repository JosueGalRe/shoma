import { create, type StateCreator } from 'zustand'
import { createJSONStorage, persist, type PersistOptions, type PersistStorage } from 'zustand/middleware'

type PersistedStoreStorage = 'localStorage' | 'sessionStorage'

type PersistedState<T> = Partial<T>
type PersistedMigration<T> = NonNullable<PersistOptions<T, PersistedState<T>>['migrate']>

const MIGRATION_FLAG = 'shoma:migrated'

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

export type PersistedStoreOptions<T> = Omit<
  PersistOptions<T, PersistedState<T>>,
  'name' | 'partialize' | 'storage' | 'version' | 'migrate'
> & {
  name: `shoma:${string}`
  version: number
  partialize: (state: T) => PersistedState<T>
  storage?: PersistedStoreStorage
  migrate: PersistedMigration<T>
}

function getPersistedStorage<T>(storage: PersistedStoreStorage): PersistStorage<T> | undefined {
  try {
    if (typeof globalThis === 'undefined') {
      return undefined
    }

    const storageInstance = storage === 'sessionStorage' ? globalThis.sessionStorage : globalThis.localStorage

    return createJSONStorage<T>(() => {
      return storageInstance
    })
  } catch {
    return undefined
  }
}

function withInitialMigration<T>(
  storage: PersistStorage<PersistedState<T>> | undefined,
  options: PersistedStoreOptions<T>,
): PersistStorage<PersistedState<T>> | undefined {
  if (!storage) {
    return storage
  }

  return {
    ...storage,
    getItem(name) {
      const storedValue = storage.getItem(name)

      if (isPromiseLike(storedValue)) {
        return storedValue.then((value) => {
          return value ?? migrateInitialState(options)
        })
      }

      return storedValue ?? migrateInitialState(options)
    },
  }
}

function isPromiseLike<T>(value: T | PromiseLike<T>): value is PromiseLike<T> {
  return typeof value === 'object' && value !== null && 'then' in value && typeof value.then === 'function'
}

function migrateInitialState<T>(
  options: PersistedStoreOptions<T>,
): { state: PersistedState<T>; version: number } | PromiseLike<{ state: PersistedState<T>; version: number }> {
  const migratedState = options.migrate(undefined, 0)

  if (isPromiseLike(migratedState)) {
    return migratedState.then((state) => {
      return { state, version: options.version }
    })
  }

  return { state: migratedState, version: options.version }
}

export function createPersistedStore<T>(creator: StateCreator<T>, options: PersistedStoreOptions<T>) {
  const storage = withInitialMigration(getPersistedStorage<PersistedState<T>>(options.storage ?? 'localStorage'), options)

  return create<T>()(
    persist(creator, {
      ...options,
      storage,
    }),
  )
}

// Zustand leaves `persist` out of a store without storage
interface RereadableStore {
  persist?: {
    getOptions: () => { name?: string }
    rehydrate: () => Promise<void> | void
  }
}

// Takes what another tab saved since this one loaded, so a write that drops one entry doesn't bring back or lose others.
// With nothing to read, the store keeps what it has in memory. localStorage only, and synchronous with it
export function rereadPersistedStore({ persist: persistence }: RereadableStore): void {
  const name = persistence?.getOptions().name

  if (name && readLegacyLocalStorageValue(name) !== null) {
    void persistence?.rehydrate()
  }
}

// Run one-time storage migration from old mimic: prefix to shoma: prefix
runStorageMigration()
