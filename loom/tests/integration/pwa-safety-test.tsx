import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths, MobileOpcode } from '@shoma/protocol-contract'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { gameflowPhaseDescriptor, queueDescriptor, queueSearchDescriptor, readyCheckDescriptor } from '@/core/lcu/queries'
import { useNavigationStore } from '@/core/navigation'
import { useUpdateSafety } from '@/core/pwa/use-update-safety'
import { LcuTransport } from '@/core/relay/lcu-transport'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useRelayStore } from '@/core/state/relay-store'

import { MockRelayClient } from '../helpers/mock-relay-client'

let query: QueryClient
let client: MockRelayClient
let transport: LcuTransport
let dispose: () => void
const container = document.createElement('div')

function Prompt() {
  const safe = useUpdateSafety()

  return <div>{safe() ? 'idle' : 'busy'}</div>
}

function status() {
  flush()

  return container.textContent
}

beforeEach(() => {
  client = new MockRelayClient()
  transport = new LcuTransport(client)
  query = new QueryClient()
  useNavigationStore.setState({ screen: { screen: 'lobby' } })
  useRelayStore.setState({ status: 'connected' })
  query.setQueryData(gameflowPhaseDescriptor.queryKey, 'Lobby')
  query.setQueryData(queueDescriptor.queryKey, { isSearching: false })
  flush()
  dispose = render(() => {
    return (
      <QueryClientProvider client={query}>
        <RelayClientContext
          value={{
            client: () => {
              return null
            },
            state: () => {
              return RelayClientState.CONNECTED
            },
            transport: () => {
              return transport
            },
          }}
        >
          <Prompt />
        </RelayClientContext>
      </QueryClientProvider>
    )
  }, container)
  expect(status()).toBe('idle')
})

afterEach(() => {
  dispose()
  transport.close()
  query.clear()
  useRelayStore.setState({ status: 'idle' })
  useNavigationStore.setState({ screen: { screen: 'connect' } })
  flush()
})

test.each(['Matchmaking', 'ReadyCheck', 'ChampSelect', null])(
  'defers updates during %s until post-game',
  (phase) => {
    query.setQueryData(gameflowPhaseDescriptor.queryKey, phase)
    expect(status()).toBe('busy')
    query.setQueryData(gameflowPhaseDescriptor.queryKey, 'EndOfGame')
    expect(status()).toBe('idle')
  },
)

test.each(['GameStart', 'InProgress', 'Reconnect'])('allows updates during %s while the match runs in the client', (phase) => {
  query.setQueryData(gameflowPhaseDescriptor.queryKey, phase)
  expect(status()).toBe('idle')
})

test('guards matchmaking before the phase catches up and while champ select leaves', () => {
  query.setQueryData(queueDescriptor.queryKey, { isSearching: true })
  expect(status()).toBe('busy')
  query.setQueryData(queueDescriptor.queryKey, { isSearching: false })
  query.setQueryData(queueSearchDescriptor.queryKey, { isCurrentlyInQueue: true })
  expect(status()).toBe('busy')
  query.setQueryData(queueSearchDescriptor.queryKey, {})
  query.setQueryData(readyCheckDescriptor.queryKey, { state: 'InProgress' })
  expect(status()).toBe('busy')
  query.setQueryData(readyCheckDescriptor.queryKey, null)
  useNavigationStore.setState({ screen: { screen: 'champ-select' } })
  expect(status()).toBe('busy')
})

test('allows Connect only once reconnection has stopped', () => {
  useRelayStore.setState({ status: 'lost' })
  expect(status()).toBe('busy')
  useNavigationStore.setState({ screen: { screen: 'connect' } })
  useRelayStore.setState({ status: 'connecting' })
  expect(status()).toBe('busy')
  useRelayStore.setState({ status: 'idle' })
  expect(status()).toBe('idle')
})

test('waits for overlapping direct writes, including a cancellation', async () => {
  const first = transport.request(LcuPaths.lobby.lobby, LcuHttpMethod.PUT)
  const second = transport.request(LcuPaths.lobby.lobby, LcuHttpMethod.DELETE)

  expect(status()).toBe('busy')
  client.emitData([MobileOpcode.RESPONSE, 0, 200, null])
  await first
  expect(status()).toBe('busy')
  transport.cancelPending()
  await expect(second).rejects.toThrow()
  expect(status()).toBe('idle')
})

test('waits for mutations even between requests', async () => {
  const mutation = query.getMutationCache().build(query, {
    mutationFn: async () => {
      return true
    },
  })
  const pending = mutation.execute(undefined)

  expect(status()).toBe('busy')
  await pending
  expect(status()).toBe('idle')
})
