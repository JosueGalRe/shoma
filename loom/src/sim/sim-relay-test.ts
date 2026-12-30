import { render } from '@solidjs/web'
import { createComponent, flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { currentSummonerDescriptor } from '@/core/lcu/queries'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { createLCUTransport, LcuTransportError } from '@/core/relay/lcu-transport'
import { RelayClient, RelayClientDisconnectedError, RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useAccountStore } from '@/core/state/account-store'
import { useRelayStore } from '@/core/state/relay-store'

import { installSimRelay, SIM_INVALID_CODE, SimRelay } from './sim-relay'
import { SimWorld } from './sim-world'

const RealWebSocket = globalThis.WebSocket

let relay: SimRelay
let client: RelayClient | null = null

function createClient(code: string): RelayClient {
  client = new RelayClient({ code, reconnectBaseDelayMs: 10, reconnectMaxDelayMs: 20, wsBaseUrl: 'ws://sim' })

  return client
}

function CacheClear() {
  useLcuCacheClear()

  return null
}

function waitForState(relayClient: RelayClient, state: RelayClientState): Promise<void> {
  return new Promise((resolve) => {
    if (relayClient.state === state) {
      resolve()

      return
    }

    const unsubscribe = relayClient.onStateChange((next) => {
      if (next === state) {
        unsubscribe()
        resolve()
      }
    })
  })
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

beforeEach(() => {
  relay = new SimRelay(new SimWorld({ captures: {} }))
  relay.latencyMs = 0
  installSimRelay(relay)
})

afterEach(() => {
  client?.close()
  client = null
  globalThis.WebSocket = RealWebSocket
})

describe('relay client against the simulated relay', () => {
  it('keeps a dropped session trying until Conduit is back, after its notice that the client closed', async () => {
    const relayClient = createClient('123456')
    const transport = createLCUTransport(relayClient)
    const clientClosed = new Promise<void>((resolve) => {
      transport.onClientClosed(resolve)
    })

    relayClient.connect()
    await waitForState(relayClient, RelayClientState.CONNECTED)

    relay.dropConduit(true)
    await clientClosed
    // The retries find no desktop until it's back
    await waitForState(relayClient, RelayClientState.FAILED_RELAY_UNREACHABLE)

    relay.restoreConduit()
    await waitForState(relayClient, RelayClientState.CONNECTED)

    transport.close()
  })

  it("doesn't retry a code that never connected", async () => {
    const relayClient = createClient(SIM_INVALID_CODE)

    relayClient.connect()
    await waitForState(relayClient, RelayClientState.FAILED_INVALID_CODE)
    await wait(60)

    expect(relayClient.state).toBe(RelayClientState.DISCONNECTED)
    expect(relay.sockets.size).toBe(0)
  })

  it('stops retrying once closed', async () => {
    const relayClient = createClient('123456')

    relayClient.connect()
    await waitForState(relayClient, RelayClientState.CONNECTED)

    relay.dropConduit(false)
    await waitForState(relayClient, RelayClientState.DISCONNECTED)
    relayClient.close()
    await wait(60)

    expect(relayClient.state).toBe(RelayClientState.DISCONNECTED)
    expect(relay.sockets.size).toBe(0)
  })

  it('what was on its way when the connection dropped fails at once', async () => {
    const relayClient = createClient('123456')
    const transport = createLCUTransport(relayClient)

    relayClient.connect()
    await waitForState(relayClient, RelayClientState.CONNECTED)
    relay.latencyMs = 1000

    const answer = transport.request('/lol-summoner/v1/current-summoner').then(
      () => {
        return 'answered'
      },
      (error: unknown) => {
        return error
      },
    )

    relay.dropConduit(false)
    await waitForState(relayClient, RelayClientState.DISCONNECTED)

    await expect(Promise.race([answer, wait(200)])).resolves.toBeInstanceOf(RelayClientDisconnectedError)
    transport.close()
  })

  it("a message still encrypting when the connection drops doesn't leave on the next one", async () => {
    const relayClient = createClient('123456')

    relayClient.connect()
    await waitForState(relayClient, RelayClientState.CONNECTED)

    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle)
    const { promise: held, resolve: release } = Promise.withResolvers<void>()
    const spy = vi.spyOn(crypto.subtle, 'encrypt').mockImplementationOnce(async (...args) => {
      await held

      return encrypt(...args)
    })
    const sent = relayClient.send('[]').then(
      () => {
        return 'sent'
      },
      (error: unknown) => {
        return error
      },
    )

    relay.dropConduit(false)
    await waitForState(relayClient, RelayClientState.DISCONNECTED)
    relay.restoreConduit()
    await waitForState(relayClient, RelayClientState.CONNECTED)
    release()

    await expect(sent).resolves.toBeInstanceOf(RelayClientDisconnectedError)
    spy.mockRestore()
  })

  it("a message still encrypting when the account changes doesn't leave, though the connection stays", async () => {
    const relayClient = createClient('123456')
    const transport = createLCUTransport(relayClient)
    const queryClient = new QueryClient()
    const messages = LcuPaths.social.conversationMessages('ahri@pvp')

    relayClient.connect()
    await waitForState(relayClient, RelayClientState.CONNECTED)
    useRelayStore.setState({ code: '123456', status: 'connected' })

    const dispose = render(() => {
      return createComponent(QueryClientProvider, {
        get children() {
          return createComponent(RelayClientContext, {
            get children() {
              return createComponent(CacheClear, {})
            },
            value: {
              client: () => {
                return relayClient
              },
              state: () => {
                return RelayClientState.CONNECTED
              },
              transport: () => {
                return transport
              },
            },
          })
        },
        client: queryClient,
      })
    }, document.createElement('div'))

    flush()

    queryClient.setQueryData(currentSummonerDescriptor.queryKey, { puuid: 'me' })
    expect(useAccountStore.getState().puuid).toBe('me')

    const [socket] = relay.sockets
    const received = vi.spyOn(relay.world, 'request')
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle)
    const { promise: held, resolve: release } = Promise.withResolvers<void>()
    const encrypting = vi.spyOn(crypto.subtle, 'encrypt').mockImplementationOnce(async (...args) => {
      await held

      return encrypt(...args)
    })
    const sent = transport.request(messages, LcuHttpMethod.POST, { body: 'mine', type: 'chat' }).then(
      () => {
        return 'sent'
      },
      (error: unknown) => {
        return error
      },
    )

    expect(encrypting).toHaveBeenCalledTimes(1)
    queryClient.setQueryData(currentSummonerDescriptor.queryKey, { puuid: 'other' })
    expect(useAccountStore.getState().puuid).toBe('other')
    await expect(sent).resolves.toBeInstanceOf(LcuTransportError)
    release()
    await transport.request(LcuPaths.gameflow.phase)
    await wait(50)

    expect([...relay.sockets]).toEqual([socket])
    expect(relayClient.state).toBe(RelayClientState.CONNECTED)
    expect(received).toHaveBeenCalledWith(LcuHttpMethod.GET, LcuPaths.gameflow.phase, undefined)
    expect(received).not.toHaveBeenCalledWith(LcuHttpMethod.POST, messages, expect.anything())

    dispose()

    useRelayStore.getState().disconnect()
    transport.close()
    encrypting.mockRestore()
  })
})
