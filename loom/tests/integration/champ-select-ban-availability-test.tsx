import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths, type LcuResult } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { bannableChampionIdsDescriptor } from '@/core/lcu/queries'
import { useChampSelect } from '@/features/champ-select'
import { i18n } from '@/i18n'
import { readChampSelectStage } from '@/screens/champ-select/components/champ-select-screen-utils'
import { ChampionPickPanel } from '@/screens/champ-select/components/champion-pick-panel'
import { createMockLcuTransport } from '@/testing/lcu-mock'

const { action, bannableChampionIds, session } = LcuPaths.champSelect
const champions = [
  { id: 1, name: 'Annie' },
  { id: 2, name: 'Olaf' },
  { id: 950, name: 'Naafiri' },
]
const allIds = [1, 2, 950]
const ban = { actorCellId: 0, championId: 0, completed: false, id: 7, isAllyAction: true, isInProgress: true, type: 'ban' }
const draft = {
  actions: [[ban]],
  gameId: 100,
  localPlayerCellId: 0,
  myTeam: [{ cellId: 0, championId: 0, summonerId: 42 }],
  queueId: 400,
  theirTeam: [],
  timer: { phase: 'BAN_PICK' },
}

let client: QueryClient
let transport: ReturnType<typeof createMockLcuTransport>
let slot: HTMLDivElement
let dispose: (() => void) | undefined

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport() {
      return () => {
        return transport
      }
    },
  }
})

function Panel() {
  const champSelect = useChampSelect()

  return (
    <ChampionPickPanel
      actionSlot={slot}
      champSelect={champSelect}
      contextId={champSelect.context.id}
      stage={readChampSelectStage(champSelect.session)}
    />
  )
}

async function advance(ms = 0) {
  flush()
  await vi.advanceTimersByTimeAsync(ms)
  flush()
}

async function open() {
  const container = document.createElement('div')

  slot = document.createElement('div')
  document.body.append(container, slot)
  dispose = render(() => {
    return (
      <QueryClientProvider client={client}>
        <ToastProvider closeLabel="Close">
          <Panel />
        </ToastProvider>
      </QueryClientProvider>
    )
  }, container)

  await advance()
}

function button(name: string) {
  const match = [...document.querySelectorAll('button')].find((element) => {
    return (element.getAttribute('aria-label') ?? element.textContent) === name
  })

  if (!match) {
    throw new Error(`Missing button: ${name}`)
  }

  return match
}

function reads(path: string = bannableChampionIds) {
  return vi.mocked(transport.request).mock.calls.filter(([url]) => {
    return url === path
  }).length
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.useFakeTimers()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['ddragon', 'latest-version'], '1.0.0')
  client.setQueryData(['ddragon', 'champions', '1.0.0', 'en'], champions)
  transport = createMockLcuTransport({
    [action(7)]: { content: null, status: 204 },
    [bannableChampionIds]: [-1],
    [session]: { ...draft, timer: { phase: 'PLANNING' } },
  })
  vi.spyOn(transport, 'request')
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  client.clear()
  transport.close()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('a live list replaces the planning sentinel and Naafiri can be hovered and banned', async () => {
  await open()
  expect(reads()).toBe(1)
  transport.emitUpdate(bannableChampionIds, allIds)
  transport.emitUpdate(session, draft)
  await advance()

  expect(button('Naafiri').disabled).toBe(false)
  expect(reads()).toBe(1)
  button('Naafiri').click()
  await advance()
  expect(button('Confirm').disabled).toBe(false)
  button('Confirm').click()
  await advance()

  const patches = vi.mocked(transport.request).mock.calls.filter(([, method]) => {
    return method === LcuHttpMethod.PATCH
  })

  expect(patches).toEqual([
    [action(7), LcuHttpMethod.PATCH, { championId: 950, completed: false, type: 'ban' }],
    [action(7), LcuHttpMethod.PATCH, { championId: 950, completed: true, type: 'ban' }],
  ])
})

test('a missed update is recovered on ban entry, keeping only the completed ban disabled', async () => {
  await open()
  transport.setState(bannableChampionIds, allIds)
  const taken = { ...ban, actorCellId: 1, championId: 2, completed: true, id: 8 }

  transport.emitUpdate(session, { ...draft, actions: [[ban, taken]] })
  await advance()

  expect(reads()).toBe(2)
  expect(reads(session)).toBe(1)
  expect(button('Annie').disabled).toBe(false)
  expect(button('Naafiri').disabled).toBe(false)
  expect(button('Olaf').disabled).toBe(true)
  expect(document.querySelector('[role="group"] [role="img"][aria-label="Olaf"]')).not.toBeNull()
})

test('mounting mid-ban refetches a fresh but empty cache entry immediately', async () => {
  client.setQueryData(bannableChampionIdsDescriptor.queryKey, [])
  transport.mockChampSelectSession(draft)
  transport.setState(bannableChampionIds, allIds)
  await open()

  expect(reads()).toBe(1)
  expect(button('Naafiri').disabled).toBe(false)
})

test('a missing roster recovers after the initial read and immediate retry both fail', async () => {
  transport.mockChampSelectSession(draft)
  transport.setState(bannableChampionIds, null, 500)
  await open()
  expect(reads()).toBe(2)
  transport.setState(bannableChampionIds, allIds)
  await advance(250)
  expect(reads()).toBe(3)
  expect(button('Naafiri').disabled).toBe(false)
})

test('a restricted list keeps Naafiri disabled without refetching', async () => {
  transport.mockChampSelectSession({ ...draft, actions: [[{ ...ban, championId: 950 }]] })
  transport.setState(bannableChampionIds, [1, 2])
  await open()
  await advance(30_000)

  expect(reads()).toBe(1)
  expect(button('Annie').disabled).toBe(false)
  expect(button('Naafiri').disabled).toBe(true)
  expect(button('Confirm').disabled).toBe(true)
})

test('a sentinel keeps the ban grid usable while backing off across session ticks until a roster arrives', async () => {
  transport.mockChampSelectSession({ ...draft, actions: [[{ ...ban, championId: 950 }]] })
  await open()
  expect(reads()).toBe(2)
  // Never hide the champion grid behind an infinite loader when the LCU only sends [-1].
  expect(document.querySelector('[role="progressbar"]')).toBeNull()
  expect(button('Naafiri').disabled).toBe(false)
  expect(button('Confirm').disabled).toBe(false)

  transport.emitUpdate(session, { ...draft, timer: { ...draft.timer, adjustedTimeLeftInPhase: 24_000 } })
  await advance(249)
  expect(reads()).toBe(2)
  await advance(1)
  expect(reads()).toBe(3)
  // Once a restricted roster arrives, champions outside it are immediately disabled.
  transport.setState(bannableChampionIds, [1, 2])
  await advance(499)
  expect(reads()).toBe(3)
  await advance(1)
  expect(button('Annie').disabled).toBe(false)
  expect(button('Naafiri').disabled).toBe(true)
  expect(button('Confirm').disabled).toBe(true)
  await advance(30_000)
  expect(reads()).toBe(4)
  expect(reads(session)).toBe(1)
})

test('shows a loader only when no champion catalog has loaded yet during ban', async () => {
  client.setQueryData(['ddragon', 'champions', '1.0.0', 'en'], [])
  transport.mockChampSelectSession(draft)
  await open()
  expect(document.querySelector('[role="progressbar"]')).not.toBeNull()

  client.setQueryData(['ddragon', 'champions', '1.0.0', 'en'], champions)
  await advance()
  expect(document.querySelector('[role="progressbar"]')).toBeNull()
  expect(button('Naafiri').disabled).toBe(false)
})

test('resyncs the champ-select session and countdown when the page becomes visible again', async () => {
  transport.mockChampSelectSession({
    ...draft,
    timer: { adjustedTimeLeftInPhase: 26_000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
  })
  await open()
  expect(reads(session)).toBe(1)

  transport.setState(session, {
    ...draft,
    timer: { adjustedTimeLeftInPhase: 14_000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
  })
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  document.dispatchEvent(new Event('visibilitychange'))
  await advance()

  expect(reads(session)).toBe(2)
})

test('retries are bounded per game and action even if the sentinel persists', async () => {
  transport.mockChampSelectSession(draft)
  await open()
  await advance(30_000)
  const attempts = reads()

  expect(attempts).toBeGreaterThan(2)
  expect(attempts).toBeLessThanOrEqual(10)
  await advance(30_000)
  expect(reads()).toBe(attempts)
  transport.emitUpdate(session, { ...draft, gameId: 101 })
  await advance()
  expect(reads()).toBe(attempts + 1)
  transport.emitUpdate(session, { ...draft, actions: [[{ ...ban, id: 9 }]], gameId: 101 })
  await advance()
  expect(reads()).toBe(attempts + 2)
})

test('completing the local ban cancels retries while another player still bans', async () => {
  transport.mockChampSelectSession(draft)
  await open()
  expect(reads()).toBe(2)
  transport.emitUpdate(session, { ...draft, actions: [[{ ...ban, completed: true }, { ...ban, actorCellId: 1, id: 8 }]] })
  await advance(30_000)
  expect(reads()).toBe(2)
})

test('an update supersedes a slower sentinel read and cancels retries', async () => {
  await open()
  const pending = Promise.withResolvers<LcuResult>()

  vi.mocked(transport.request).mockReturnValueOnce(pending.promise)
  transport.emitUpdate(session, draft)
  await advance()
  expect(reads()).toBe(2)
  transport.emitUpdate(bannableChampionIds, allIds)
  await advance()
  pending.resolve({ content: [-1], status: 200 })
  await advance(30_000)
  expect(reads()).toBe(2)
  expect(button('Naafiri').disabled).toBe(false)
})

test('unmount cancels a pending refetch and discards its late result', async () => {
  await open()
  const pending = Promise.withResolvers<LcuResult>()

  vi.mocked(transport.request).mockReturnValueOnce(pending.promise)
  transport.emitUpdate(session, draft)
  await advance()
  expect(reads()).toBe(2)
  dispose?.()
  dispose = undefined
  pending.resolve({ content: allIds, status: 200 })
  await advance(30_000)
  expect(client.getQueryData(bannableChampionIdsDescriptor.queryKey)).toEqual([-1])
  expect(reads()).toBe(2)
})
