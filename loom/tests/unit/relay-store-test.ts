import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import {
  createInitialRelayStoreState,
  reduceConnect,
  reduceDisconnect,
  reduceLose,
  reduceReconnect,
  reduceSetError,
  relayStoreSelectors,
  type RelayStoreState,
  useRelayStore,
} from '../../src/core/state/relay-store'
import { useSessionStore } from '../../src/core/state/session-store'
import { clearPersistedReturnUrl, readPersistedReturnUrl } from '../../src/lib/session-utils'

class StorageMock implements Storage {
  readonly #values = new Map<string, string>()

  get length(): number {
    return this.#values.size
  }

  clear(): void {
    this.#values.clear()
  }

  getItem(key: string): string | null {
    return this.#values.get(key) ?? null
  }

  key(index: number): string | null {
    return [...this.#values.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.#values.delete(key)
  }

  setItem(key: string, value: string): void {
    this.#values.set(key, value)
  }
}

const originalWindow = globalThis.window
const originalLocalStorage = globalThis.localStorage
const originalSessionStorage = globalThis.sessionStorage

function installStorage(): { localStorage: StorageMock; sessionStorage: StorageMock } {
  const localStorage = new StorageMock()
  const sessionStorage = new StorageMock()

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage, sessionStorage },
  })

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStorage,
  })

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: sessionStorage,
  })

  return { localStorage, sessionStorage }
}

beforeEach(() => {
  installStorage()
  useSessionStore.getState().setConnectionCode('')
  useSessionStore.getState().logout()
  useRelayStore.setState({ code: '', error: null, lostReason: null, status: 'idle' })
})

afterEach(() => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: originalLocalStorage })
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: originalSessionStorage })
})

describe('relay session store integration', () => {
  test('builds initial state from the centralized connection code', () => {
    useSessionStore.getState().setConnectionCode('222222')

    expect(createInitialRelayStoreState()).toEqual({ code: '222222', error: null, lostReason: null, status: 'connecting' })
  })

  test("a pairing link waits for its CONNECT instead of resuming the last session", () => {
    useSessionStore.getState().setConnectionCode('222222')
    globalThis.history.replaceState(null, '', '/?code=123456')

    expect(createInitialRelayStoreState().status).toBe('idle')

    globalThis.history.replaceState(null, '', '/')
    expect(createInitialRelayStoreState().status).toBe('connecting')
  })

  test('reads and clears return URLs through session utilities', () => {
    useSessionStore.getState().setReturnUrl('/connected/lobby')

    expect(readPersistedReturnUrl()).toBe('/connected/lobby')

    clearPersistedReturnUrl()
    expect(readPersistedReturnUrl()).toBeNull()
  })
})

describe('relay reducers and store actions', () => {
  test('connect trims valid codes', () => {
    const state = reduceConnect({ code: '', error: 'old', lostReason: null, status: 'idle' }, ' 123456 ')

    expect(state).toEqual({ code: '123456', error: null, lostReason: null, status: 'connecting' })
  })

  test('rejects empty connect and reconnect attempts', () => {
    const state: RelayStoreState = { code: '', error: null, lostReason: null, status: 'idle' }

    expect(reduceConnect(state, '  ')).toEqual({ code: '', error: 'Connection code is required.', lostReason: null, status: 'error' })
    expect(reduceReconnect(state)).toEqual({ code: '', error: 'Connection code is required.', lostReason: null, status: 'error' })
  })

  test('reconnect falls back to persisted codes', () => {
    useSessionStore.getState().setConnectionCode('999888')

    expect(reduceReconnect({ code: '', error: 'lost', lostReason: null, status: 'disconnected' })).toEqual({
      code: '999888',
      error: null,
      lostReason: null,
      status: 'connecting',
    })
  })

  test('disconnect and setError update status without losing code', () => {
    const connected: RelayStoreState = { code: '123456', error: null, lostReason: null, status: 'connected' }

    expect(reduceDisconnect(connected)).toEqual({ code: '123456', error: null, lostReason: null, status: 'disconnected' })
    expect(reduceSetError(connected, new Error('denied'))).toEqual({ code: '123456', error: 'denied', lostReason: null, status: 'error' })
    expect(reduceSetError(connected, null)).toEqual(connected)
  })

  test('a lost session keeps its code, and its reason after connecting again', () => {
    const connected: RelayStoreState = { code: '123456', error: null, lostReason: null, status: 'connected' }
    const lost = reduceLose(connected, 'client-closed')

    expect(lost).toEqual({ code: '123456', error: null, lostReason: 'client-closed', status: 'lost' })
    expect(reduceLose(lost, 'pc').lostReason).toBe('pc')

    useRelayStore.setState(lost)
    useRelayStore.getState().setConnected()
    expect(useRelayStore.getState()).toMatchObject({ lostReason: 'client-closed', status: 'connected' })
  })

  test('store actions apply reducer state transitions', () => {
    useRelayStore.getState().connect('654321')
    expect(useRelayStore.getState()).toMatchObject({ code: '654321', status: 'connecting' })
    expect(useSessionStore.getState().connectionCode).toBe('654321')

    useSessionStore.getState().setReturnUrl('/connected/lobby')
    useRelayStore.getState().disconnect()
    expect(useRelayStore.getState()).toMatchObject({ code: '654321', status: 'disconnected' })
    expect(useSessionStore.getState().returnUrl).toBe('')
  })

  test('exports stable selectors without changing the store API', () => {
    const state = useRelayStore.getState()

    expect(relayStoreSelectors.code(state)).toBe('')
    expect(relayStoreSelectors.error(state)).toBeNull()
    expect(relayStoreSelectors.status(state)).toBe('idle')
    expect(relayStoreSelectors.connect(state)).toBe(state.connect)
    expect(relayStoreSelectors.disconnect(state)).toBe(state.disconnect)
    expect(relayStoreSelectors.setConnected(state)).toBe(state.setConnected)
    expect(relayStoreSelectors.setError(state)).toBe(state.setError)

    expect(Object.keys(state).toSorted()).toEqual([
      'code',
      'connect',
      'disconnect',
      'error',
      'lose',
      'lostReason',
      'reconnect',
      'setConnected',
      'setError',
      'status',
    ])
  })
})
