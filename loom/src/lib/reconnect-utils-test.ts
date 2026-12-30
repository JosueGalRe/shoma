import { createRoot, createSignal, flush } from 'solid-js'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { type AppScreen, pathToScreen, screenToPath } from '@/core/navigation/navigation-types'
import { RelayClientState } from '@/core/relay/relay-client'

import { DEFAULT_CONNECTED_PATH, getReconnectErrorKey, isReconnectDevRoute } from './reconnect-utils'

import type { RelayStatus } from '@/core/state/relay-store'

const [clientStateSignal, setClientStateSignal] = createSignal<RelayClientState>(RelayClientState.DISCONNECTED)
let currentRelayStatus: RelayStatus = 'idle'
const [screenSignal, setScreenSignal] = createSignal<AppScreen>({ screen: 'lobby' })

const mocks = vi.hoisted(() => {
  return {
    clearPersistedReturnUrl: vi.fn(),
    code: '123456',
    connect: vi.fn(),
    disconnect: vi.fn(),
    lose: vi.fn(),
    readPersistedReturnUrl: vi.fn<() => string | null>(),
    replaceScreen: vi.fn(),
    setConnected: vi.fn(),
    setError: vi.fn(),
  }
})

// What the hook subscribed to the transport's notice that the client closed
const clientClosed = vi.hoisted((): { listener: (() => void) | null } => {
  return { listener: null }
})

vi.mock('@/core/navigation', () => {
  const nav = {
    replaceScreen: mocks.replaceScreen,
    get screen() {
      return screenSignal()
    },
  }

  return {
    pathToScreen,
    screenToPath,
    useNavigationStore: () => {
      return nav
    },
  }
})

vi.mock('@/core/relay/use-relay-client', () => {
  return {
    useSharedRelayClient: () => {
      return {
        client: () => {
          return null
        },
        state: clientStateSignal,
      }
    },
  }
})

vi.mock('@/core/relay/use-relay-state', () => {
  const transport = {
    onClientClosed: (listener: () => void) => {
      clientClosed.listener = listener

      return () => {
        clientClosed.listener = null
      }
    },
  }

  return {
    useSharedLCUTransport: () => {
      return () => {
        return transport
      }
    },
  }
})

vi.mock('@/core/state/relay-store', () => {
  const store = {
    get code() {
      return mocks.code
    },
    connect: mocks.connect,
    disconnect: mocks.disconnect,
    lose: mocks.lose,
    setConnected: mocks.setConnected,
    setError: mocks.setError,
    get status() {
      return currentRelayStatus
    },
  }

  const useRelayStore = Object.assign(
    () => {
      return store
    },
    {
      getState: () => {
        return store
      },
    },
  )

  return {
    useRelayStore,
  }
})

vi.mock('@/lib/session-utils', () => {
  return {
    clearPersistedReturnUrl: () => {
      return mocks.clearPersistedReturnUrl()
    },
    readPersistedReturnUrl: () => {
      return mocks.readPersistedReturnUrl()
    },
  }
})

const { useGlobalSessionReconnect } = await import('./reconnect-utils')

let dispose: (() => void) | null = null

function mountHook(): void {
  createRoot((stop) => {
    dispose = stop
    useGlobalSessionReconnect()
  })

  flush()
}

beforeEach(() => {
  vi.clearAllMocks()
  setClientStateSignal(RelayClientState.DISCONNECTED)
  currentRelayStatus = 'idle'
  setScreenSignal({ screen: 'lobby' })
  flush()
  mocks.code = '123456'
  mocks.readPersistedReturnUrl.mockReturnValue('/connected/champ-select')
})

afterEach(() => {
  dispose?.()
  dispose = null
})

describe('reconnect utils', () => {
  test('exposes the default connected path and dev-route detection', () => {
    expect(DEFAULT_CONNECTED_PATH).toBe('/connected/lobby')
    expect(isReconnectDevRoute('/prototype')).toBe(true)
    expect(isReconnectDevRoute('/prototype-header/foo')).toBe(true)
    expect(isReconnectDevRoute('/connected/lobby')).toBe(false)
  })

  test('maps reconnect failures to connection error keys', () => {
    expect(getReconnectErrorKey(RelayClientState.CONNECTED)).toBeNull()
    expect(getReconnectErrorKey(RelayClientState.FAILED_RELAY_UNREACHABLE)).toBe('connection.errors.relayUnreachable')
    expect(getReconnectErrorKey(RelayClientState.FAILED_SESSION_EXPIRED)).toBe('connection.errors.sessionExpired')
  })

  test('does not auto reconnect for a disconnected six-digit code', () => {
    currentRelayStatus = 'disconnected'

    mountHook()

    expect(mocks.connect).not.toHaveBeenCalled()
  })

  test('does not auto reconnect on the connect screen', () => {
    currentRelayStatus = 'disconnected'
    setScreenSignal({ screen: 'connect' })
    flush()

    mountHook()

    expect(mocks.connect).not.toHaveBeenCalled()
  })

  test('redirects to the persisted return url after connecting', () => {
    setClientStateSignal(RelayClientState.CONNECTED)
    flush()

    mountHook()

    expect(mocks.setConnected).toHaveBeenCalledTimes(1)
    expect(mocks.readPersistedReturnUrl).toHaveBeenCalledTimes(1)
    expect(mocks.clearPersistedReturnUrl).toHaveBeenCalledTimes(1)
    expect(mocks.replaceScreen).toHaveBeenCalledWith({ screen: 'champ-select' })
  })

  test('keeps the session lost when the relay drops while connected', () => {
    setClientStateSignal(RelayClientState.DISCONNECTED)
    currentRelayStatus = 'connected'
    flush()

    mountHook()

    expect(mocks.lose).toHaveBeenCalledWith('pc')
    expect(mocks.disconnect).not.toHaveBeenCalled()
    expect(mocks.replaceScreen).not.toHaveBeenCalled()
  })

  test('keeps a lost session while its retries find no desktop', () => {
    setClientStateSignal(RelayClientState.FAILED_RELAY_UNREACHABLE)
    currentRelayStatus = 'lost'
    flush()

    mountHook()

    expect(mocks.lose).not.toHaveBeenCalled()
    expect(mocks.disconnect).not.toHaveBeenCalled()
  })

  test('ends a lost session the relay refuses for good and returns to connect', () => {
    setClientStateSignal(RelayClientState.FAILED_SESSION_EXPIRED)
    currentRelayStatus = 'lost'
    flush()

    mountHook()

    expect(mocks.disconnect).toHaveBeenCalledTimes(1)
    expect(mocks.setError).toHaveBeenCalledWith('connection.errors.sessionExpired')
    expect(mocks.replaceScreen).toHaveBeenCalledWith({ screen: 'connect' }, { stripCode: true })
  })

  test("loses the session on Conduit's notice and stays lost while the socket is still up", () => {
    setClientStateSignal(RelayClientState.CONNECTED)
    currentRelayStatus = 'connected'
    flush()

    mountHook()

    clientClosed.listener?.()
    expect(mocks.lose).toHaveBeenCalledWith('client-closed')

    currentRelayStatus = 'lost'

    expect(mocks.setConnected).toHaveBeenCalledTimes(1)

    setClientStateSignal(RelayClientState.DISCONNECTED)
    flush()
    setClientStateSignal(RelayClientState.CONNECTED)
    flush()

    expect(mocks.setConnected).toHaveBeenCalledTimes(2)
  })

  test('sets a reconnect error for failed relay states', () => {
    setClientStateSignal(RelayClientState.FAILED_SESSION_EXPIRED)
    flush()

    mountHook()

    expect(mocks.disconnect).toHaveBeenCalledTimes(1)
    expect(mocks.setError).toHaveBeenCalledWith('connection.errors.sessionExpired')
  })
})
