import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { i18n } from '@/i18n'
import { ChampSelectScreen } from '@/screens/champ-select/champ-select-screen'
import { createMockLcuTransport } from '@/testing/lcu-mock'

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
const session = LcuPaths.champSelect.session
let transport: ReturnType<typeof createMockLcuTransport>
let client: QueryClient
let dispose: () => void

vi.mock('@/components/layout/chat-button', () => {
  return { ChatButton: () => null }
})
vi.mock('@/core/relay/use-relay-state', () => {
  return { useSharedLCUTransport: () => () => transport }
})

async function settle() {
  flush()
  await vi.advanceTimersByTimeAsync(50)
  flush()
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.useFakeTimers()
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', async () => Response.json([]))
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  transport = createMockLcuTransport({ [session]: draft })
  vi.spyOn(transport, 'request')
  dispose = render(() => {
    return (
      <QueryClientProvider client={client}>
        <ToastProvider closeLabel="Close">
          <ChampSelectScreen />
        </ToastProvider>
      </QueryClientProvider>
    )
  }, document.body.appendChild(document.createElement('div')))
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

function dialog() {
  return document.querySelector('[role="alertdialog"]')
}

async function answerSwap(answer: string) {
  const button = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find((element) => {
    return element.textContent?.toLowerCase() === answer
  })

  expect(button).toBeDefined()
  button?.click()
  await settle()
}

test.each(['accept', 'decline'])('can %s an incoming position swap before anyone picks', async (answer) => {
  const path = `/lol-champ-select/v1/session/position-swaps/16/${answer}`
  transport.setState(path, null, 204)
  transport.emitUpdate(session, { ...draft, positionSwaps: [incoming], trades: [{ ...incoming, state: 'INVALID' }] })
  await settle()

  expect(dialog()).not.toBeNull()
  expect(dialog()?.textContent).toContain('Support')
  await answerSwap(answer)
  expect(transport.request).toHaveBeenCalledWith(path, LcuHttpMethod.POST)
})

test('a champion trade with the same id still goes to champion swaps', async () => {
  const path = '/lol-champ-select/v1/session/champion-swaps/16/accept'
  transport.setState(path, null, 204)
  transport.emitUpdate(session, { ...draft, positionSwaps: [{ ...incoming, state: 'SENT' }], trades: [incoming] })
  await settle()

  await answerSwap('accept')
  expect(transport.request).toHaveBeenCalledWith(path, LcuHttpMethod.POST)
})

test('a withdrawn position swap closes without a reply', async () => {
  transport.emitUpdate(session, { ...draft, positionSwaps: [incoming] })
  await settle()
  expect(dialog()).not.toBeNull()

  transport.emitUpdate(session, { ...draft, positionSwaps: [{ ...incoming, state: 'AVAILABLE' }] })
  await settle()
  expect(dialog()).toBeNull()
  expect(transport.request).not.toHaveBeenCalledWith(expect.anything(), LcuHttpMethod.POST)
})
