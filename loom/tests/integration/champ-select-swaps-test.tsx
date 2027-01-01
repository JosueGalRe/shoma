import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { type ToastManager, useToast } from '@shoma/ui/use-toast'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, expect, type MockInstance, test, vi } from 'vitest'

import { i18n } from '@/i18n'
import { ChampSelectScreen } from '@/screens/champ-select/champ-select-screen'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

import recordedDraft from '../fixtures/champ-select/20260803-095011-session.json'
import pickOrderSwaps from '../fixtures/champ-select/20260803-095037-pick-order-swaps.json'

const draft = {
  actions: [],
  gameId: 100,
  localPlayerCellId: 1,
  myTeam: [
    { assignedPosition: 'bottom', cellId: 1, championId: 0 },
    { assignedPosition: 'utility', cellId: 4, championId: 0 },
  ],
  queueId: 400,
  theirTeam: [],
  timer: { phase: 'PLANNING' },
}
const incoming = { cellId: 4, id: 16, state: 'RECEIVED' }
const { session } = LcuPaths.champSelect
let transport: MockLcuTransport
let requestSpy: MockInstance<MockLcuTransport['request']>
let client: QueryClient
let dispose: () => void
let toast: ToastManager

vi.mock('@/components/layout/chat-button', () => {
  return {
    ChatButton: () => {
      return null
    },
  }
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

async function settle() {
  flush()
  await vi.advanceTimersByTimeAsync(50)
  flush()
}

function Screen() {
  toast = useToast()

  return <ChampSelectScreen />
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.useFakeTimers()
  vi.stubGlobal('scrollTo', vi.fn())

  vi.stubGlobal('fetch', async () => {
    return Response.json([])
  })

  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  transport = createMockLcuTransport({ [session]: draft })
  requestSpy = vi.spyOn(transport, 'request')

  dispose = render(
    () => {
      return (
        <QueryClientProvider client={client}>
          <ToastProvider closeLabel="Close">
            <Screen />
          </ToastProvider>
        </QueryClientProvider>
      )
    },
    document.body.appendChild(document.createElement('div')),
  )

  await settle()
})

afterEach(() => {
  dispose()
  client.clear()
  transport.close()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function snackbar() {
  return document.querySelector('[role="status"][data-type]')
}

async function answerSwap(answer: string) {
  const button = [...document.querySelectorAll<HTMLButtonElement>('[role="status"] button')].find((element) => {
    return element.getAttribute('aria-label')?.toLowerCase() === answer
  })

  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  expect(button).toBeDefined()
  button?.click()
  await settle()
}

test.each(['accept', 'decline'])('can %s an incoming position swap before anyone picks', async (answer) => {
  const path = `/lol-champ-select/v1/session/position-swaps/16/${answer}`

  transport.setState(path, null, 204)
  transport.emitUpdate(session, { ...draft, positionSwaps: [incoming], trades: [{ ...incoming, state: 'INVALID' }] })
  await settle()

  expect(snackbar()?.textContent).toContain('Support')
  await answerSwap(answer)
  expect(requestSpy).toHaveBeenCalledWith(path, LcuHttpMethod.POST)
})

test.each(['accept', 'decline'])('can %s a recorded pick order swap using the swap id', async (answer) => {
  const path = `/lol-champ-select/v1/session/pick-order-swaps/18/${answer}`

  transport.setState(path, null, 204)
  transport.emitUpdate(session, { ...recordedDraft, pickOrderSwaps })
  await settle()

  expect(snackbar()?.textContent).toContain('pick #5')
  await answerSwap(answer)
  expect(requestSpy).toHaveBeenCalledWith(path, LcuHttpMethod.POST)
})

test('a withdrawn pick order swap closes without a reply', async () => {
  transport.emitUpdate(session, { ...recordedDraft, pickOrderSwaps })
  await settle()
  expect(snackbar()).not.toBeNull()

  transport.emitUpdate(session, recordedDraft)
  await settle()
  expect(snackbar()).toBeNull()
  expect(requestSpy).not.toHaveBeenCalledWith(expect.anything(), LcuHttpMethod.POST)
})

test('a champion trade with the same id still goes to champion swaps', async () => {
  const path = '/lol-champ-select/v1/session/champion-swaps/16/accept'

  transport.setState(path, null, 204)
  transport.emitUpdate(session, { ...draft, positionSwaps: [{ ...incoming, state: 'SENT' }], trades: [incoming] })
  await settle()

  await answerSwap('accept')
  expect(requestSpy).toHaveBeenCalledWith(path, LcuHttpMethod.POST)
})

test('a withdrawn position swap closes without a reply', async () => {
  transport.emitUpdate(session, { ...draft, positionSwaps: [incoming] })
  await settle()
  expect(snackbar()).not.toBeNull()

  transport.emitUpdate(session, { ...draft, positionSwaps: [{ ...incoming, state: 'AVAILABLE' }] })
  await settle()
  expect(snackbar()).toBeNull()
  expect(requestSpy).not.toHaveBeenCalledWith(expect.anything(), LcuHttpMethod.POST)
})

test('a received offer leaves the search focused and stays actionable through session updates', async () => {
  const search = document.querySelector('input')

  expect(search).toBeTruthy()
  search?.focus()

  const offered = { ...draft, positionSwaps: [incoming] }

  transport.emitUpdate(session, offered)
  await settle()
  expect(document.activeElement).toBe(search)

  const accept = snackbar()?.querySelector('button')

  expect(accept).toBeTruthy()

  await vi.advanceTimersByTimeAsync(6000)
  transport.emitUpdate(session, { ...offered, timer: { phase: 'BAN_PICK' } })
  await settle()
  expect(snackbar()?.querySelector('button')).toBe(accept)
  expect(requestSpy).not.toHaveBeenCalledWith(expect.anything(), LcuHttpMethod.POST)
})

test('a time-limited swap takes priority over notices until the client withdraws it', async () => {
  toast.add({ title: 'Saved', type: 'success' })
  await settle()
  transport.emitUpdate(session, { ...draft, positionSwaps: [incoming] })
  await settle()
  expect(snackbar()?.textContent).toContain('Support')

  transport.emitUpdate(session, draft)
  await settle()
  expect(snackbar()?.textContent).toBe('Saved')
})

test('a failed response keeps the offer available for retry', async () => {
  const path = '/lol-champ-select/v1/session/position-swaps/16/accept'

  transport.setState(path, null, 500)
  transport.emitUpdate(session, { ...draft, positionSwaps: [incoming] })
  await settle()
  await answerSwap('accept')
  expect(snackbar()?.getAttribute('data-type')).toBe('error')
  expect(snackbar()?.textContent).toContain('Support')

  transport.setState(path, null, 204)
  await answerSwap('accept')

  expect(
    requestSpy.mock.calls.filter(([url]) => {
      return url === path
    }),
  ).toHaveLength(2)
})

test('asking for a champion still needs confirmation before sending', async () => {
  const path = '/lol-champ-select/v1/session/champion-swaps/16/request'

  transport.setState(path, null, 204)
  transport.emitUpdate(session, { ...draft, trades: [{ ...incoming, state: 'AVAILABLE' }] })
  await settle()
  document.querySelector<HTMLButtonElement>('button[aria-label="Show teams"]')?.click()
  await settle()
  document.querySelector<HTMLButtonElement>('button[aria-label^="Trade for"]')?.click()
  await settle()
  expect(requestSpy).not.toHaveBeenCalledWith(path, LcuHttpMethod.POST)
  expect(snackbar()).toBeNull()

  document.querySelector<HTMLButtonElement>('[role="alertdialog"] button')?.click()
  await settle()
  expect(requestSpy).toHaveBeenCalledWith(path, LcuHttpMethod.POST)
})
