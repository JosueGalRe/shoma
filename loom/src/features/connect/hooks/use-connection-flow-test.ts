import { type Accessor, createRoot, createSignal, flush } from 'solid-js'

import { MobileOpcode } from '@shoma/protocol-contract'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RelayClientState } from '@/core/relay/relay-client'

import type { RecentSession } from '../recent-sessions-store'
import type { RelayClientState as RelayClientStateValue } from '@/core/relay/relay-client'
import type { RelayStatus } from '@/core/state/relay-store'

interface FakeRelayClient {
  emit: (payload: string) => void
  onData: ReturnType<typeof vi.fn>
  send: ReturnType<typeof vi.fn>
}

interface ConnectionFlowResult {
  code: Accessor<string>
  fillAndConnect: (code: string) => void
  handleConnect: (code: string) => void
  onRemoveRecent: (code: string) => void
  recentSessions: Accessor<RecentSession[]>
}

const [clientSignal, setClientSignal] = createSignal<FakeRelayClient | null>(null)
const [clientStateSignal, setClientStateSignal] = createSignal<RelayClientStateValue>(RelayClientState.DISCONNECTED)
const [errorSignal, setErrorSignal] = createSignal<string | null>(null)
const [pairingCodeSignal, setPairingCodeSignal] = createSignal<string | undefined>(undefined)
const [recentSessionsSignal, setRecentSessionsSignal] = createSignal<RecentSession[]>([{ code: '111111', deviceName: null }])
const [statusSignal, setStatusSignal] = createSignal<RelayStatus>('idle')

interface ConnectionFlowMocks {
  addRecentSession: (code: string) => void
  clearPairingCode: () => void
  code: string
  connect: (code: string) => void
  disconnect: () => void
  error: string | null
  pairingCode: string | undefined
  removeRecentSession: (code: string) => void
  replaceScreen: (next: unknown, options?: unknown) => void
  requestNotificationPermission: () => void
  setConnected: () => void
  setError: (error: string | null) => void
  setRecentSessionDeviceName: (code: string, deviceName: string) => void
  status: RelayStatus
}

const mocks = vi.hoisted<ConnectionFlowMocks>(() => {
  return {
    addRecentSession: vi.fn(),
    clearPairingCode: vi.fn(),
    code: '',
    connect: vi.fn(),
    disconnect: vi.fn(),
    error: null,
    pairingCode: undefined,
    removeRecentSession: vi.fn(),
    replaceScreen: vi.fn(),
    requestNotificationPermission: vi.fn(),
    setConnected: vi.fn(),
    setError: vi.fn(),
    setRecentSessionDeviceName: vi.fn(),
    status: 'idle',
  }
})

function setError(nextError: string | null): void {
  mocks.error = nextError
  setErrorSignal(nextError)
}

function setPairingCode(nextCode: string | undefined): void {
  mocks.pairingCode = nextCode
  setPairingCodeSignal(nextCode)
}

function setStatus(nextStatus: RelayStatus): void {
  mocks.status = nextStatus
  setStatusSignal(nextStatus)
}

vi.mock('@/core/navigation', () => {
  const nav = {
    clearPairingCode: mocks.clearPairingCode,
    get pairingCode() {
      return pairingCodeSignal()
    },
    replaceScreen: mocks.replaceScreen,
  }

  return {
    useNavigationStore: Object.assign(
      () => {
        return nav
      },
      {
        getState: () => {
          return {
            clearPairingCode: mocks.clearPairingCode,
            pairingCode: mocks.pairingCode,
            replaceScreen: mocks.replaceScreen,
          }
        },
      },
    ),
  }
})

vi.mock('@/core/relay/use-relay-client', () => {
  return {
    useSharedRelayClient: () => {
      return {
        client: clientSignal,
        state: clientStateSignal,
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
    get error() {
      return errorSignal()
    },
    setConnected: mocks.setConnected,
    setError: mocks.setError,
    get status() {
      return statusSignal()
    },
  }

  return {
    useRelayStore: Object.assign(
      () => {
        return store
      },
      {
        getState: () => {
          return {
            code: mocks.code,
            connect: mocks.connect,
            disconnect: mocks.disconnect,
            error: mocks.error,
            setConnected: mocks.setConnected,
            setError: mocks.setError,
            status: mocks.status,
          }
        },
      },
    ),
  }
})

vi.mock('@/features/notifications/notification-manager', () => {
  return {
    requestNotificationPermission: () => {
      return mocks.requestNotificationPermission()
    },
  }
})

vi.mock('../recent-sessions-store', () => {
  const store = {
    get recentSessions() {
      return recentSessionsSignal()
    },
  }

  return {
    addRecentSession: (code: string) => {
      mocks.addRecentSession(code)
    },
    removeRecentSession: (code: string) => {
      mocks.removeRecentSession(code)
    },
    setRecentSessionDeviceName: (code: string, deviceName: string) => {
      mocks.setRecentSessionDeviceName(code, deviceName)
    },
    useRecentSessionsStore: () => {
      return store
    },
  }
})

const { useConnectionFlow } = await import('./use-connection-flow')

let dispose: (() => void) | null = null
let result: ConnectionFlowResult | null = null

function mountHook(): ConnectionFlowResult {
  dispose?.()

  result = createRoot((stop) => {
    dispose = stop

    return useConnectionFlow()
  })

  flush()

  return result
}

function createFakeRelayClient(): FakeRelayClient {
  const listeners = new Set<(payload: string) => void>()

  return {
    emit(payload: string) {
      listeners.forEach((listener) => {
        listener(payload)
      })
    },
    onData: vi.fn((listener: (payload: string) => void) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    }),
    send: vi.fn(() => {
      return Promise.resolve()
    }),
  }
}

describe('useConnectionFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.code = ''
    setClientSignal(null)
    setClientStateSignal(RelayClientState.DISCONNECTED)
    setError(null)
    setPairingCode(undefined)
    setRecentSessionsSignal([{ code: '111111', deviceName: null }])
    setStatus('idle')
    flush()
  })

  afterEach(() => {
    dispose?.()
    dispose = null
    result = null
  })

  it('prefills the URL code without auto-connecting', () => {
    mocks.code = '123456'
    setPairingCode('336077')
    flush()

    const flow = mountHook()

    expect(flow.code()).toBe('336077')
    expect(mocks.connect).not.toHaveBeenCalled()
  })

  it('does not prefill the persisted relay code', () => {
    mocks.code = '123456'

    const flow = mountHook()

    expect(flow.code()).toBe('')
    expect(mocks.connect).not.toHaveBeenCalled()
  })

  it('updates the form code when a pairing code arrives later', () => {
    const flow = mountHook()

    expect(flow.code()).toBe('')

    setPairingCode('654321')
    flush()

    expect(flow.code()).toBe('654321')
  })

  it('records a manual pairing after connection and leaves the redirect to global reconnect', () => {
    const flow = mountHook()

    vi.clearAllMocks()
    flow.handleConnect('336077')
    flush()

    expect(mocks.connect).toHaveBeenCalledWith('336077')
    expect(mocks.addRecentSession).not.toHaveBeenCalled()

    setClientStateSignal(RelayClientState.CONNECTED)
    flush()

    expect(mocks.addRecentSession).toHaveBeenCalledWith('336077')
    expect(mocks.clearPairingCode).not.toHaveBeenCalled()
    expect(mocks.replaceScreen).not.toHaveBeenCalled()
    expect(mocks.setConnected).not.toHaveBeenCalled()
  })

  it('connects from recent sessions filling the form too', () => {
    const flow = mountHook()

    vi.clearAllMocks()
    flow.fillAndConnect('111111')
    flush()

    expect(flow.code()).toBe('111111')
    expect(mocks.connect).toHaveBeenCalledWith('111111')
    expect(flow.recentSessions()).toEqual([{ code: '111111', deviceName: null }])
  })

  it('removes a recent session through the exposed remove handler', () => {
    const flow = mountHook()

    vi.clearAllMocks()
    flow.onRemoveRecent('111111')

    expect(mocks.removeRecentSession).toHaveBeenCalledWith('111111')
  })

  it('removes the pending session when the code no longer exists on the relay', () => {
    const flow = mountHook()

    flow.fillAndConnect('111111')
    setClientStateSignal(RelayClientState.FAILED_INVALID_CODE)
    flush()

    expect(mocks.removeRecentSession).toHaveBeenCalledWith('111111')
    expect(mocks.addRecentSession).not.toHaveBeenCalled()
  })

  it('removes the pending session when the session expired on the relay', () => {
    const flow = mountHook()

    flow.fillAndConnect('111111')
    setClientStateSignal(RelayClientState.FAILED_SESSION_EXPIRED)
    flush()

    expect(mocks.removeRecentSession).toHaveBeenCalledWith('111111')
  })

  it('stores the desktop device name once the version response arrives', () => {
    const client = createFakeRelayClient()

    setClientSignal(client)
    flush()

    const flow = mountHook()

    flow.handleConnect('336077')
    setClientStateSignal(RelayClientState.CONNECTED)
    flush()

    expect(client.send).toHaveBeenCalledWith(JSON.stringify([MobileOpcode.VERSION]))

    client.emit(JSON.stringify([MobileOpcode.VERSION_RESPONSE, '0.1.0', 'GAMING-PC']))

    expect(mocks.setRecentSessionDeviceName).toHaveBeenCalledWith('336077', 'GAMING-PC')

    client.emit(JSON.stringify([MobileOpcode.VERSION_RESPONSE, '0.1.0', 'OTHER-PC']))

    expect(mocks.setRecentSessionDeviceName).toHaveBeenCalledTimes(1)
  })
})
