import { createSignal, runWithOwner } from 'solid-js'

export type StorePartial<T extends object> = Partial<T> | ((state: T) => Partial<T>)
export type StoreSet<T extends object> = (partial: StorePartial<T>) => void
export type StoreGet<T extends object> = () => T
export type StoreListener<T extends object> = (state: T, previousState: T) => void
export type StoreCreator<T extends object> = (set: StoreSet<T>, get: StoreGet<T>) => T

export interface SolidStore<T extends object> {
  (): Readonly<T>
  readonly state: Readonly<T>
  getState: () => T
  setState: (partial: StorePartial<T>) => void
  subscribe: (listener: StoreListener<T>) => () => void
}

interface SignalEntry {
  read: () => unknown
  write: (next: () => unknown) => void
}

export interface CreateSolidStoreOptions<T extends object> {
  onAfterSet?: (state: T, previousState: T) => void
}

function createFieldSignal(initialValue: unknown): SignalEntry {
  const [read, write] = runWithOwner(null, () => {
    return createSignal<unknown>(initialValue, { equals: Object.is })
  })

  return {
    read,
    write(next) {
      write(next)
    },
  }
}

export function createSolidStore<T extends object>(
  creator: StoreCreator<T>,
  options?: CreateSolidStoreOptions<T>,
): SolidStore<T> {
  const listeners = new Set<StoreListener<T>>()
  const signals = new Map<PropertyKey, SignalEntry>()
  let snapshot: T

  function getState(): T {
    return snapshot
  }

  function setState(partial: StorePartial<T>): void {
    const patch = typeof partial === 'function' ? partial(snapshot) : partial

    if (Object.is(patch, snapshot)) {
      return
    }

    const entries = Object.entries(patch)
    const changedEntries: [string, unknown][] = []

    for (const [key, value] of entries) {
      if (!Object.is(Reflect.get(snapshot, key), value)) {
        changedEntries.push([key, value])
      }
    }

    if (changedEntries.length === 0) {
      return
    }

    const previousState = snapshot

    snapshot = { ...snapshot, ...patch }

    for (const [key, value] of changedEntries) {
      const existing = signals.get(key)

      if (existing) {
        existing.write(() => {
          return value
        })
      } else if (typeof value !== 'function') {
        signals.set(key, createFieldSignal(value))
      }
    }

    options?.onAfterSet?.(snapshot, previousState)

    for (const listener of listeners) {
      listener(snapshot, previousState)
    }
  }

  const initialState = creator(setState, getState)

  snapshot = initialState

  for (const key of Object.keys(initialState)) {
    const value = Reflect.get(initialState, key)

    if (typeof value !== 'function') {
      signals.set(key, createFieldSignal(value))
    }
  }

  const reactive: Readonly<T> = new Proxy(initialState, {
    get(target, property, receiver) {
      const entry = signals.get(property)

      if (entry) {
        return entry.read()
      }

      return Reflect.get(snapshot, property, receiver) ?? Reflect.get(target, property, receiver)
    },
  })

  function subscribe(listener: StoreListener<T>): () => void {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  }

  function useStore(): Readonly<T> {
    return reactive
  }

  return Object.assign(useStore, {
    getState,
    setState,
    state: reactive,
    subscribe,
  })
}
