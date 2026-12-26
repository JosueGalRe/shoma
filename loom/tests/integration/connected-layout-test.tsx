import { act } from 'react'

import { LcuHttpMethod, LcuPaths, type LcuHttpMethodValue, type LcuResult } from '@shoma/protocol-contract'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  type RouterHistory,
  RouterProvider,
} from '@tanstack/react-router'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useRelayStore } from '@/core/state/relay-store'
import { initialUiStoreState, useUiStore } from '@/core/state/ui-store'
import { i18n } from '@/i18n/config'
import { useChampSelect } from '@/features/champ-select'
import { ConnectedRouteComponent } from '@/routes/connected/-route-component'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

const SCREENS = ['lobby', 'champ-select', 'create-lobby', 'quick-play', 'select-position'] as const
const AHRI = { availability: 'chat', gameName: 'Ahri', gameTag: 'LAN', id: 'ahri@pvp', puuid: 'ahri', summonerId: 1 }
const BRAUM = { availability: 'chat', gameName: 'Braum', gameTag: 'LAN', id: 'braum@pvp', puuid: 'braum', summonerId: 2 }

const SESSION = {
  actions: [],
  myTeam: [],
  theirTeam: [],
  timer: { adjustedTimeLeftInPhase: 30_000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
}

let root: Root | null = null
let queryClient: QueryClient
let history: RouterHistory
let transport: MockLcuTransport
// How long the client takes to answer a path
let delays = new Map<string, number>()
// Answers of the messages on their way, oldest first
let sends: { body: unknown; path: string; settle: (status: number) => void }[] = []

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return transport
    },
  }
})

async function settle(ms = 20): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, ms)
    })
  })
}

async function emit(path: string, content: unknown): Promise<void> {
  await act(async () => {
    transport.emitUpdate(path, content)
  })
  await settle()
}

function createScreen(name: string) {
  return function Screen() {
    return <main>{name}</main>
  }
}

function ChampSelectScreen() {
  useChampSelect()

  return <main>champ-select</main>
}

async function openAt(url: string, { phase = 'ReadyCheck', wide = false } = {}): Promise<void> {
  vi.stubGlobal('matchMedia', (query: string) => {
    return { addEventListener() {}, matches: wide && query.includes('min-width'), media: query, removeEventListener() {} }
  })
  transport.mockGameflowPhase(phase)

  const rootRoute = createRootRoute({
    component: () => {
      useLcuCacheClear()

      return <Outlet />
    },
  })
  const connectedRoute = createRoute({
    component: ConnectedRouteComponent,
    getParentRoute: () => {
      return rootRoute
    },
    path: '/connected',
  })
  const screens = SCREENS.map((path) => {
    return createRoute({
      component: path === 'champ-select' ? ChampSelectScreen : createScreen(path),
      getParentRoute: () => {
        return connectedRoute
      },
      path,
    })
  })

  history = createMemoryHistory({ initialEntries: ['/connected/lobby', url], initialIndex: 1 })

  const router = createRouter({ history, routeTree: rootRoute.addChildren([connectedRoute.addChildren(screens)]) })
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')

  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <RelayClientContext value={{ client: null, state: RelayClientState.CONNECTED, transport: null }}>
          <RouterProvider router={router} />
        </RelayClientContext>
      </QueryClientProvider>,
    )
  })
  await settle(60)
}

function readScreen(): string | null | undefined {
  return document.querySelector('main')?.textContent
}

function readField(): HTMLInputElement {
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Message"]')

  if (!field) {
    throw new Error('No chat open')
  }

  return field
}

async function write(value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(readField(), value)
    readField().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function openChat(id: string): Promise<void> {
  await act(async () => {
    useUiStore.getState().setSocialOpen(true)
    useUiStore.getState().setOpenChat({ id, kind: 'friend', open: true })
  })
  await settle()
}

// The League client comes back with this account while Conduit keeps the session
async function signInto(puuid: string): Promise<void> {
  act(() => {
    useRelayStore.getState().lose('client-closed')
  })
  transport.setState(LcuPaths.summoner.currentSummoner, { gameName: puuid, puuid, summonerId: 9 })
  act(() => {
    useRelayStore.getState().setConnected()
  })
  await settle()
}

function loseConnection(): void {
  act(() => {
    useRelayStore.getState().lose('pc')
  })
}

async function reconnect(): Promise<void> {
  act(() => {
    useRelayStore.getState().setConnected()
  })
  await settle(60)
}

async function closeLostModal(): Promise<void> {
  const close = [...document.querySelectorAll('button')].find((button) => {
    return button.textContent === i18n.t('common.close')
  })

  await act(async () => {
    close?.click()
  })
  await settle(400)
}

async function goBack(): Promise<void> {
  await act(async () => {
    history.back()
  })
  await settle(400)
}

async function submit(): Promise<void> {
  await act(async () => {
    readField().form?.requestSubmit()
  })
}

async function answerSend(index: number, status = 200): Promise<void> {
  await act(async () => {
    sends[index]?.settle(status)
  })
  await settle()
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.stubGlobal('fetch', async () => {
    throw new Error('offline')
  })
  await i18n.changeLanguage('en')
  sends = []
  delays = new Map()
  transport = createMockLcuTransport({
    [LcuPaths.social.conversations]: [
      { id: 'ahri@pvp', participants: [{ pid: 'ahri@pvp' }], type: 'chat' },
      { id: 'braum@pvp', participants: [{ pid: 'braum@pvp' }], type: 'chat' },
    ],
    [LcuPaths.social.friends]: [AHRI, BRAUM],
    [LcuPaths.summoner.currentSummoner]: { gameName: 'Me', puuid: 'me', summonerId: 9 },
  })

  const { request } = transport
  const pending = new Set<(error: Error) => void>()

  transport.request = (path: string, method?: LcuHttpMethodValue, body?: unknown): Promise<LcuResult> => {
    if (useRelayStore.getState().status === 'lost') {
      return Promise.reject(new Error('disconnected'))
    }

    if (method === LcuHttpMethod.POST && path.endsWith('/messages')) {
      return new Promise((resolve) => {
        sends.push({
          body: body && typeof body === 'object' ? Reflect.get(body, 'body') : undefined,
          path,
          settle: (status) => {
            resolve({ content: null, status })
          },
        })
      })
    }

    const answer = request(path, method, body)

    return new Promise((resolve, reject) => {
      pending.add(reject)
      setTimeout(() => {
        pending.delete(reject)
        resolve(answer)
      }, delays.get(path) ?? 0)
    })
  }
  transport.cancelPending = () => {
    pending.forEach((reject) => {
      reject(new Error('cancelled'))
    })
    pending.clear()
  }
  useUiStore.setState(initialUiStoreState)
  useRelayStore.setState({ code: '111111', status: 'connected' })
})

afterEach(() => {
  act(() => {
    useRelayStore.getState().disconnect()
    root?.unmount()
  })
  root = null
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('the match starts', () => {
  test.each([
    '/connected/select-position?slot=first',
    '/connected/create-lobby',
    '/connected/quick-play',
    '/connected/lobby',
  ])('opens champ select from %s', async (url) => {
    await openAt(url)
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
    expect(history.location.href).toBe('/connected/champ-select')
  })

  test('stays where it is when the client skips champ select', async () => {
    await openAt('/connected/quick-play')
    await emit(LcuPaths.champSelect.session, { ...SESSION, skipChampionSelect: true })
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('quick-play')
  })

  test('stays where it is when it loads into a game that skips champ select', async () => {
    transport.mockChampSelectSession({ ...SESSION, skipChampionSelect: true })
    await openAt('/connected/quick-play', { phase: 'ChampSelect' })

    expect(readScreen()).toBe('quick-play')
  })

  test('opens a custom game, which has neither search nor ready check', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
  })

  test.each([
    [true, 'quick-play'],
    [false, 'champ-select'],
  ])('back from a lost connection, waits for a session slower than the phase (skips: %s)', async (skips, screen) => {
    await openAt('/connected/quick-play')
    act(() => {
      useRelayStore.getState().lose('pc')
    })
    transport.mockGameflowPhase('ChampSelect')
    transport.mockChampSelectSession({ ...SESSION, skipChampionSelect: skips })
    delays.set(LcuPaths.champSelect.session, 60)
    act(() => {
      useRelayStore.getState().setConnected()
    })
    await settle(30)
    expect(readScreen()).toBe('quick-play')
    await settle(100)
    expect(readScreen()).toBe(screen)
  })

  test('live, opens at once though the session is loading', async () => {
    await openAt('/connected/lobby')
    delays.set(LcuPaths.champSelect.session, 10_000)
    act(() => {
      useRelayStore.getState().lose('pc')
    })
    act(() => {
      useRelayStore.getState().setConnected()
    })
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
  })

  test('going back does not reopen it, and the next match still does', async () => {
    await openAt('/connected/select-position?slot=first')
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await act(async () => {
      history.back()
    })
    await settle(400)
    await emit(LcuPaths.champSelect.session, { ...SESSION, gameMode: 'CLASSIC' })

    expect(readScreen()).toBe('lobby')

    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
  })

  describe('and the connection drops', () => {
    beforeEach(async () => {
      await openAt('/connected/select-position?slot=first')
      await emit(LcuPaths.champSelect.session, { ...SESSION, gameId: 1 })
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')
      expect(readScreen()).toBe('champ-select')
    })

    test('another game that started meanwhile opens, though the last one was left', async () => {
      await goBack()
      expect(readScreen()).toBe('lobby')
      loseConnection()
      transport.mockChampSelectSession({ ...SESSION, gameId: 2 })
      await reconnect()

      expect(readScreen()).toBe('champ-select')
    })

    test('the same game, left before, stays left', async () => {
      await goBack()
      loseConnection()
      await reconnect()
      expect(readScreen()).toBe('lobby')

      loseConnection()
      await closeLostModal()
      await reconnect()
      expect(readScreen()).toBe('lobby')
    })

    test('the same game opens again when only closing the notice left it', async () => {
      loseConnection()
      await closeLostModal()
      expect(readScreen()).toBe('lobby')
      await reconnect()

      expect(readScreen()).toBe('champ-select')
    })
  })

  test("opens it in a background tab, whose timers don't run in time", async () => {
    await openAt('/connected/lobby')

    const now = vi.spyOn(Date, 'now')

    // The clock jumps a second between the change and the next tick
    now.mockReturnValueOnce(Date.now()).mockReturnValue(Date.now() + 1000)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    now.mockRestore()

    expect(readScreen()).toBe('champ-select')
  })

  test('closes Social and its chat over the screens, keeps the draft, and lets them open again', async () => {
    await openAt('/connected/select-position?slot=first')
    await openChat(AHRI.id)
    await write('one sec')
    useUiStore.getState().setLobbyInviteOverlayOpen(true)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(useUiStore.getState()).toMatchObject({
      isLobbyInviteOverlayOpen: false,
      isSocialOpen: false,
      openChat: { id: AHRI.id, open: false },
    })

    await openChat(AHRI.id)
    expect(readField().value).toBe('one sec')
    await emit(LcuPaths.champSelect.session, { ...SESSION, gameMode: 'CLASSIC' })
    expect(useUiStore.getState().openChat.open).toBe(true)
  })

  test('keeps the chat open beside the screens in a wide window', async () => {
    await openAt('/connected/create-lobby', { wide: true })
    await openChat(AHRI.id)
    await write('one sec')
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
    expect(readField().value).toBe('one sec')
  })
})

describe('chat drafts', () => {
  beforeEach(async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })
    await openChat(AHRI.id)
  })

  test('each chat keeps its own, from the first frame', async () => {
    await write('for Ahri')

    // Right at the commit that names Braum, before anything else runs
    act(() => {
      useUiStore.getState().setOpenChat({ id: BRAUM.id, kind: 'friend', open: true })
    })
    expect(readField().value).toBe('')
    expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)

    await write('for Braum')
    await openChat(AHRI.id)
    expect(readField().value).toBe('for Ahri')

    await submit()
    expect(sends).toMatchObject([{ body: 'for Ahri', path: expect.stringContaining('ahri') }])
    await answerSend(0)
    expect(readField().value).toBe('')
    await openChat(BRAUM.id)
    expect(readField().value).toBe('for Braum')
  })

  test('a sent message only takes its own text, even with Social closed', async () => {
    await write('hello')
    await submit()
    await submit()
    expect(sends).toHaveLength(1)

    // Another chat doesn't wait for it
    await openChat(BRAUM.id)
    await write('hello')
    await submit()
    expect(sends).toHaveLength(2)

    await act(async () => {
      useUiStore.getState().setSocialOpen(false)
    })
    await settle()
    await answerSend(0)
    await openChat(AHRI.id)
    expect(readField().value).toBe('')
    await openChat(BRAUM.id)
    expect(readField().value).toBe('hello')
    await write('hello again')
    await answerSend(1)
    expect(readField().value).toBe('hello again')
  })

  test('a failed message stays written', async () => {
    await write('hello')
    await submit()
    await answerSend(0, 500)

    expect(readField().value).toBe('hello')
    expect(document.body.textContent).toContain(i18n.t('social.chat.failed'))
  })

  test('they outlive a lost connection, not the session nor the account', async () => {
    await write('hello')
    await act(async () => {
      useRelayStore.getState().lose('pc')
    })
    await act(async () => {
      useRelayStore.getState().setConnected()
    })
    await settle()
    expect(readField().value).toBe('hello')

    await signInto('other')
    expect(readField().value).toBe('')
    await signInto('me')
    expect(readField().value).toBe('hello')

    await act(async () => {
      useRelayStore.getState().disconnect()
      useRelayStore.getState().connect('111111')
      useRelayStore.getState().setConnected()
    })
    expect(readField().value).toBe('')
  })

  test('back from a lost connection, shows and sends nothing until the client says whose it is', async () => {
    await write('secret')
    act(() => {
      useRelayStore.getState().lose('client-closed')
    })
    expect(readField().value).toBe('')
    expect(readField().disabled).toBe(true)

    transport.setState(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    delays.set(LcuPaths.summoner.currentSummoner, 60)
    act(() => {
      useRelayStore.getState().setConnected()
    })
    expect(readField().value).toBe('')
    await settle(20)
    expect(readField().value).toBe('')
    expect(readField().disabled).toBe(true)
    await submit()
    expect(sends).toEqual([])

    await settle(100)
    expect(readField().value).toBe('')
    expect(readField().disabled).toBe(false)
  })

  test("the last account's messages don't show under the next one", async () => {
    const path = LcuPaths.social.conversationMessages(AHRI.id)

    await emit(path, [{ body: 'old secret', fromPuuid: 'ahri', id: '1', timestamp: 1, type: 'chat' }])
    await openChat(AHRI.id)
    expect(document.body.textContent).toContain('old secret')

    act(() => {
      useRelayStore.getState().lose('client-closed')
    })
    transport.setState(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    transport.setState(path, [])
    delays.set(path, 100)
    act(() => {
      useRelayStore.getState().setConnected()
    })
    expect(document.body.textContent).not.toContain('old secret')
    await settle(50)
    expect(document.body.textContent).not.toContain('old secret')
  })

  test('without an identity it waits, and works as soon as the client says it', async () => {
    transport.setState(LcuPaths.summoner.currentSummoner, null, 404)
    act(() => {
      useRelayStore.getState().lose('client-closed')
    })
    act(() => {
      useRelayStore.getState().setConnected()
    })
    await settle()
    expect(readField().disabled).toBe(true)

    await emit(LcuPaths.summoner.currentSummoner, { gameName: 'Me', puuid: 'me', summonerId: 9 })
    expect(readField().disabled).toBe(false)
  })

  test('the same text written again while the first is on its way stays', async () => {
    await write('ok')
    await submit()
    await write('')
    await write('ok')
    await answerSend(0)

    expect(readField().value).toBe('ok')
  })

  test('a friend in a group listed first is written to in private', async () => {
    const group = { id: 'team@muc', participants: [{ id: AHRI.id }, { id: 'me@pvp' }], type: 'clash' }

    await emit(LcuPaths.social.conversations, [group, { id: AHRI.id, participants: [], type: 'chat' }])
    await write('private')
    await submit()
    // The list changes while it is on its way: it still goes where it was sent
    await emit(LcuPaths.social.conversations, [group])
    await answerSend(0)
    await write('private too')
    await submit()
    await settle()

    expect(
      sends.map(({ path }) => {
        return path
      }),
    ).toEqual([LcuPaths.social.conversationMessages(AHRI.id), LcuPaths.social.conversationMessages(AHRI.id)])
  })

  test("offline it fails at once, and doesn't leave later", async () => {
    transport.request = async () => {
      throw new Error('disconnected')
    }
    onlineManager.setOnline(false)
    await write('later')
    await submit()
    await settle()
    onlineManager.setOnline(true)

    expect(document.body.textContent).toContain(i18n.t('social.chat.failed'))
    expect(readField().value).toBe('later')
  })

  test("another account without losing the connection takes none of the last one's chat", async () => {
    const path = LcuPaths.social.conversationMessages(AHRI.id)

    await emit(path, [{ body: 'old secret', fromPuuid: 'ahri', id: '1', timestamp: 1, type: 'chat' }])
    await write('mine')
    expect(document.body.textContent).toContain('old secret')

    delays.set(path, 60)
    // One more read of the last account is still on its way
    await emit(`${path}/2`, {})
    await act(async () => {
      transport.setState(path, [{ body: 'new talk', fromPuuid: 'ahri', id: '3', timestamp: 1, type: 'chat' }])
      transport.emitUpdate(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    })
    expect(document.body.textContent).not.toContain('old secret')
    expect(readField().value).toBe('')
    await settle(50)
    expect(document.body.textContent).not.toContain('old secret')
    await settle(100)
    expect(document.body.textContent).toContain('new talk')
    expect(readField().disabled).toBe(false)

    await write('hers')
    await submit()
    expect(sends).toHaveLength(1)
  })

  test("a late answer about the last account doesn't bring it back", async () => {
    await write('mine')
    delays.set(LcuPaths.summoner.currentSummoner, 60)
    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: ['lcu', 'summoner'] })
    })
    await emit(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    await settle(100)

    expect(readField().value).toBe('')
  })

  test.each([
    ['the account changes', () => {
      transport.emitUpdate(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    }],
    ['the connection drops and another account is back', () => {
      useRelayStore.getState().lose('client-closed')
      transport.setState(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
      useRelayStore.getState().setConnected()
    }],
    ['the player signs out', () => {
      transport.emitUpdate(LcuPaths.summoner.currentSummoner, null, 404)
    }],
  ])("a first message doesn't leave if %s while its conversation opens", async (_case, change) => {
    await emit(LcuPaths.social.conversations, [])
    await write('mine')
    delays.set(LcuPaths.social.conversations, 60)
    await submit()
    await act(async () => {
      change()
    })
    await settle(150)

    expect(sends).toEqual([])
  })

  test("writes to the friend's own chat as the client lists it, without participants", async () => {
    await emit(LcuPaths.social.conversations, [
      { id: 'team@muc', type: 'clash' },
      { id: AHRI.id, type: 'chat' },
    ])
    await write('private')
    await submit()

    expect(sends[0]?.path).toBe(LcuPaths.social.conversationMessages(AHRI.id))
  })
})

describe('turn notifications', () => {
  const shown: string[] = []

  function createTurn(type: 'ban' | 'pick', seconds: number, { id = 1, isInProgress = true } = {}) {
    return {
      ...SESSION,
      actions: [[{ actorCellId: 0, championId: 0, completed: false, id, isInProgress, type }]],
      localPlayerCellId: 0,
      myTeam: [{ cellId: 0, championId: 0 }],
      timer: { adjustedTimeLeftInPhase: seconds * 1000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
    }
  }

  beforeEach(async () => {
    shown.length = 0
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted'

        constructor(_title: string, { tag = '' }: NotificationOptions = {}) {
          shown.push(tag.split(':')[0] ?? '')
        }

        close() {}
      },
    )
    await openAt('/connected/lobby')
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
  })

  test('come once per action, also away from champ select and back', async () => {
    await emit(LcuPaths.champSelect.session, createTurn('ban', 25))
    expect(shown).toEqual(['your-turn-ban'])

    await act(async () => {
      history.push('/connected/lobby')
    })
    await settle(60)
    await emit(LcuPaths.champSelect.session, createTurn('pick', 25, { id: 2 }))
    expect(readScreen()).toBe('lobby')
    expect(shown).toEqual(['your-turn-ban', 'your-turn-pick'])

    await act(async () => {
      history.push('/connected/champ-select')
    })
    await settle(60)
    expect(readScreen()).toBe('champ-select')
    expect(shown).toEqual(['your-turn-ban', 'your-turn-pick'])
  })

  test('the low timer comes once, though the clock wavers around ten', async () => {
    for (const seconds of [9, 10, 9, 10, 8]) {
      // eslint-disable-next-line no-await-in-loop -- One update after the other
      await emit(LcuPaths.champSelect.session, createTurn('pick', seconds))
    }

    expect(shown).toEqual(['your-turn-pick', 'low-timer'])
  })

  test("the first pick's waits for the reveal of the bans to end", async () => {
    await emit(LcuPaths.champSelect.session, createTurn('pick', 31, { isInProgress: false }))
    expect(shown).toEqual([])

    await emit(LcuPaths.champSelect.session, createTurn('pick', 31))
    expect(shown).toEqual(['your-turn-pick'])
  })

  test('the next champ select tells its turns again', async () => {
    await emit(LcuPaths.champSelect.session, createTurn('pick', 25))
    await emit(LcuPaths.champSelect.session, null)
    await emit(LcuPaths.champSelect.session, createTurn('pick', 25))

    expect(shown).toEqual(['your-turn-pick', 'your-turn-pick'])
  })

  test('another game tells its turns again, though the ids repeat and its start was missed', async () => {
    await emit(LcuPaths.champSelect.session, { ...createTurn('ban', 25), gameId: 1 })
    loseConnection()
    transport.mockChampSelectSession({ ...createTurn('ban', 25), gameId: 2 })
    await reconnect()

    expect(shown).toEqual(['your-turn-ban', 'your-turn-ban'])
  })

  test('the same turn is not told again after closing the notice of the lost connection', async () => {
    await emit(LcuPaths.champSelect.session, { ...createTurn('ban', 9), gameId: 1 })
    expect(shown).toEqual(['your-turn-ban', 'low-timer'])
    loseConnection()
    await closeLostModal()
    await reconnect()

    expect(shown).toEqual(['your-turn-ban', 'low-timer'])
  })

  test('nothing is told from what the client said before the connection dropped', async () => {
    await emit(LcuPaths.champSelect.session, { ...createTurn('pick', 10), gameId: 1 })
    loseConnection()
    await settle(1500)
    expect(shown).toEqual(['your-turn-pick'])

    delays.set(LcuPaths.champSelect.session, 80)
    transport.mockChampSelectSession({ ...createTurn('pick', 8), gameId: 1 })
    act(() => {
      useRelayStore.getState().setConnected()
    })
    await settle(40)
    expect(shown).toEqual(['your-turn-pick'])
    await settle(100)
    expect(shown).toEqual(['your-turn-pick', 'low-timer'])
  })
})
