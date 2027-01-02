import { createComponent, render } from '@solidjs/web'
import { flush } from 'solid-js'

import { RelayOpcode } from '@shoma/protocol-contract'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { resetNavigationForTest, useNavigationStore } from '@/core/navigation'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientProvider } from '@/core/relay/relay-client-provider'
import { type RelayStatus, useRelayStore } from '@/core/state/relay-store'
import { useSessionStore } from '@/core/state/session-store'
import { useConnectionFlow } from '@/features/connect/hooks/use-connection-flow'
import { clearRecentSessions, getRecentSessions } from '@/features/connect/recent-sessions-store'
import { installSimRelay, SIM_INVALID_CODE, SimRelay } from '@/sim/sim-relay'
import { SimWorld } from '@/sim/sim-world'

import { DEFAULT_CONNECTED_PATH, getReconnectErrorKey, isReconnectDevRoute, useGlobalSessionReconnect } from './reconnect-utils'

const RealWebSocket = globalThis.WebSocket
const realSetTimeout = globalThis.setTimeout
const RECONNECT_FIRST_DELAY_MS = 750
const RECONNECT_SECOND_DELAY_MS = 1500
const SIM_CLOSE_HANDSHAKE_MS = 16
const FAKE_TIMERS = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as const

let dispose: (() => void) | undefined
let relay: SimRelay
let flow: ReturnType<typeof useConnectionFlow>

function mountHooks() {
  dispose = render(() => {
    return createComponent(RelayClientProvider, {
      get children() {
        useGlobalSessionReconnect()
        flow = useConnectionFlow()

        return null
      },
    })
  }, document.createElement('div'))

  flush()
}

function waitRealTick(): Promise<void> {
  return new Promise((resolve) => {
    realSetTimeout(resolve, 1)
  })
}

async function waitForCondition(assertion: () => void, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    flush()

    try {
      assertion()

      return
    } catch {
      // Step 1ms of fake time to flush 0ms/next-tick sim timers, then yield a real tick for WebCrypto.
    }

    await vi.advanceTimersByTimeAsync(1)
    flush()

    try {
      assertion()

      return
    } catch {
      await waitRealTick()
    }
  }

  await vi.advanceTimersByTimeAsync(1)
  flush()
  assertion()
}

async function waitForStatus(status: RelayStatus) {
  await waitForCondition(() => {
    expect(useRelayStore.getState().status).toBe(status)
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: [...FAKE_TIMERS] })
  relay = new SimRelay(new SimWorld({ captures: {} }))
  relay.latencyMs = 0
  installSimRelay(relay)
  globalThis.history.replaceState(null, '', '/?sim=1&code=123456')
  resetNavigationForTest()
  useRelayStore.setState({ code: '', error: null, lostReason: null, status: 'idle' })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  globalThis.WebSocket = RealWebSocket
  Reflect.deleteProperty(document, 'startViewTransition')
  vi.restoreAllMocks()
  useRelayStore.getState().disconnect()
  clearRecentSessions()
  globalThis.history.replaceState(null, '', '/')
  flush()
  vi.clearAllTimers()
  vi.useRealTimers()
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

  test.each(['connect', 'lobby'] as const)('does not reopen a disconnected code on %s', (screen) => {
    useRelayStore.setState({ code: '123456', status: 'disconnected' })
    resetNavigationForTest({ screen: { screen } })
    mountHooks()

    expect(relay.sockets.size).toBe(0)
  })

  test('recovers a dropped connection before the pairing transition commits, with one redirect', async () => {
    const updates: (() => void)[] = []
    const replace = vi.spyOn(globalThis.history, 'replaceState')

    Reflect.set(document, 'startViewTransition', (update: () => void) => {
      updates.push(update)

      return {}
    })

    useSessionStore.getState().setReturnUrl('/connected/champ-select')
    mountHooks()
    flow.handleConnect(flow.code())
    await waitForStatus('connected')
    expect(useNavigationStore.getState().screen).toEqual({ screen: 'connect' })
    expect(relay.sockets.size).toBe(1)

    flow.handleCancel()
    expect(useRelayStore.getState().status).toBe('connected')
    relay.dropConduit(false)
    await waitForStatus('lost')
    expect(useRelayStore.getState().lostReason).toBe('pc')
    expect(useSessionStore.getState().connectionCode).toBe('123456')

    expect(JSON.parse(localStorage.getItem('shoma:connection') ?? 'null')).toMatchObject({
      state: { connectionCode: '123456' },
    })

    relay.restoreConduit()
    await vi.advanceTimersByTimeAsync(RECONNECT_FIRST_DELAY_MS)
    await waitForStatus('connected')

    expect(relay.sockets.size).toBe(1)
    expect(updates).toHaveLength(1)
    expect(replace).toHaveBeenCalledOnce()
    expect(globalThis.location.search).toBe('?sim=1')
    expect(useSessionStore.getState().returnUrl).toBe('')
    expect(getRecentSessions()).toMatchObject([{ code: '123456' }])
    updates[0]()
    expect(useNavigationStore.getState()).toMatchObject({ pairingCode: undefined, screen: { screen: 'champ-select' } })
    expect(globalThis.history.state.screen).toEqual({ screen: 'champ-select' })
  })

  test('replaces an in-flight code without losing the new socket and closes it on disposal', async () => {
    mountHooks()
    flow.handleConnect('123456')
    flush()

    const [first] = relay.sockets

    expect(first).toBeDefined()
    flow.handleConnect('654321')
    flush()
    expect(relay.sockets.has(first)).toBe(false)
    await waitForStatus('connected')
    expect(relay.sockets.size).toBe(1)
    expect(useSessionStore.getState().connectionCode).toBe('654321')
    expect(getRecentSessions()).toMatchObject([{ code: '654321' }])
    expect(useNavigationStore.getState().screen).toEqual({ screen: 'lobby' })

    dispose?.()
    dispose = undefined
    flush()
    expect(relay.sockets.size).toBe(0)
    expect(useSessionStore.getState().connectionCode).toBe('654321')
  })

  test('keeps the client-closed reason while retries find no desktop', async () => {
    mountHooks()
    flow.handleConnect('123456')
    await waitForStatus('connected')

    const opened = vi.spyOn(relay.sockets, 'add')

    relay.dropConduit(true)

    await waitForCondition(() => {
      expect(useRelayStore.getState()).toMatchObject({ lostReason: 'client-closed', status: 'lost' })
      expect(relay.sockets.size).toBe(0)
    })

    await vi.advanceTimersByTimeAsync(RECONNECT_FIRST_DELAY_MS)

    await waitForCondition(() => {
      expect(opened).toHaveBeenCalled()
      expect(relay.sockets.size).toBe(0)
    })

    await vi.advanceTimersByTimeAsync(SIM_CLOSE_HANDSHAKE_MS)

    expect(useRelayStore.getState()).toMatchObject({ lostReason: 'client-closed', status: 'lost' })
    expect(useSessionStore.getState().connectionCode).toBe('123456')
    relay.restoreConduit()
    await vi.advanceTimersByTimeAsync(RECONNECT_SECOND_DELAY_MS)
    await waitForStatus('connected')
  })

  test('ends a lost session when the relay refuses it for good', async () => {
    mountHooks()
    flow.handleConnect('123456')
    await waitForStatus('connected')
    useRelayStore.getState().lose('client-closed')

    const [socket] = relay.sockets

    const data = JSON.stringify([RelayOpcode.ERROR, { code: 'session_expired' }])

    socket.dispatchEvent(new MessageEvent('message', { data }))
    await waitForStatus('error')

    expect(useRelayStore.getState().error).toBe('connection.errors.sessionExpired')
    expect(useSessionStore.getState().connectionCode).toBe('')
    expect(useNavigationStore.getState().screen).toEqual({ screen: 'connect' })
    expect(relay.sockets.size).toBe(0)
  })

  test('reports a rejected pairing without redirecting or saving the failed code', async () => {
    mountHooks()
    flow.handleConnect(SIM_INVALID_CODE)
    await waitForStatus('error')

    expect(useRelayStore.getState().error).toBe('connection.errors.invalidCode')
    expect(useSessionStore.getState().connectionCode).toBe('')
    expect(useNavigationStore.getState().screen).toEqual({ screen: 'connect' })
    expect(relay.sockets.size).toBe(0)
  })

  test('ends an unaccepted pairing when the socket closes without a refusal', async () => {
    relay.setApprovalMode('manual')
    mountHooks()
    flow.handleConnect('123456')
    flush()
    expect(relay.sockets.size).toBe(1)

    relay.dropConduit(false)
    await waitForStatus('disconnected')

    expect(useSessionStore.getState().connectionCode).toBe('')
    expect(useNavigationStore.getState().screen).toEqual({ screen: 'connect' })
    expect(relay.sockets.size).toBe(0)
  })
})
