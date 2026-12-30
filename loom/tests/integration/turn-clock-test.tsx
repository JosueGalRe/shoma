import { readFileSync } from 'node:fs'

import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useRelayStore } from '@/core/state/relay-store'
import { useChampSelect } from '@/features/champ-select'
import { TurnNotifications } from '@/features/champ-select/components/turn-notifications'
import { notify } from '@/features/notifications/notification-manager'
import { isRecord } from '@/lib/type-guards'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

const events = readFileSync('tests/fixtures/champ-select/20260803-212722-ws-events.jsonl', 'utf8').split('\n')

let dispose: (() => void) | null = null
let transport: MockLcuTransport

vi.mock('@/features/notifications/notification-manager', () => {
  return { closeNotification: vi.fn(), notify: vi.fn() }
})

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return () => {
        return transport
      }
    },
  }
})

function Counter() {
  const champSelect = useChampSelect()

  return <output>{champSelect.timer}</output>
}

// The session of that line of a recorded game, with it being the turn of whoever acts then
async function play(line: number, change: Record<string, unknown> = {}): Promise<void> {
  const event: unknown = JSON.parse(events[line - 1] ?? '')

  if (!isRecord(event) || !isRecord(event.data)) {
    throw new Error(`No session in line ${line}`)
  }

  const session = { ...event.data, ...change }

  transport.emitUpdate(LcuPaths.champSelect.session, session)
  flush()
  await vi.advanceTimersByTimeAsync(0)
  flush()
}

async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
  flush()
}

function readCounter(): number {
  return Number(document.querySelector('output')?.textContent)
}

function readToldLowTimers() {
  return vi.mocked(notify).mock.calls.filter(([event]) => {
    return event === 'low-timer'
  })
}

beforeEach(async () => {
  vi.useFakeTimers()

  vi.stubGlobal('fetch', async () => {
    throw new Error('offline')
  })

  vi.mocked(notify).mockClear()
  useRelayStore.setState({ code: '111111', error: null, lostReason: null, status: 'connected' })
  transport = createMockLcuTransport()

  const container = document.createElement('div')
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  document.body.append(container)

  dispose = render(() => {
    return (
      <QueryClientProvider client={queryClient}>
        <RelayClientContext
          value={{
            client: () => {
              return null
            },
            state: () => {
              return RelayClientState.CONNECTED
            },
            transport: () => {
              return null
            },
          }}
        >
          <TurnNotifications />

          <Counter />
        </RelayClientContext>
      </QueryClientProvider>
    )
  }, container)

  flush()
  await vi.advanceTimersByTimeAsync(0)
  flush()
})

afterEach(() => {
  dispose?.()
  dispose = null
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("a turn's clock", () => {
  test('starts over with the next turn, though both have the same seconds and the updates between were lost', async () => {
    await play(237)
    await pass(7463)
    expect(readCounter()).toBe(18)
    await play(267)
    expect(readCounter()).toBe(25)

    await pass(15_000)
    expect(readToldLowTimers()).toEqual([])
    await pass(1500)
    expect(readToldLowTimers()).toHaveLength(1)
  })

  test('starts over with another game in the same turn', async () => {
    await play(237)
    await pass(7000)
    await play(237, { gameId: 7 })

    expect(readCounter()).toBe(25)
  })

  test('goes on from the reveal of the bans to the first pick, which end together', async () => {
    await play(201)
    await pass(6000)
    expect(readCounter()).toBe(26)
    await play(219)

    expect(readCounter()).toBe(26)
  })
})
