import { act } from 'react'

import { LcuHttpMethod, LcuPaths, type LcuHttpMethodValue, type LcuResult } from '@shoma/protocol-contract'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createBrowserHistory,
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
import { CreateLobbyRouteComponent } from '@/routes/connected/create-lobby/-route-component'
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
// What's written to the lobby
let writes: string[] = []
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

let isWide = false
const widthListeners = new Set<() => void>()

async function resize(wide: boolean): Promise<void> {
  await act(async () => {
    isWide = wide
    widthListeners.forEach((listener) => {
      listener()
    })
  })
  await settle(400)
}

async function openAt(url: string, { browser = false, creates = false, phase = 'ReadyCheck', wide = false } = {}): Promise<void> {
  isWide = wide
  widthListeners.clear()
  vi.stubGlobal('matchMedia', (query: string) => {
    return {
      addEventListener(_type: string, listener: () => void) {
        widthListeners.add(listener)
      },
      matches: isWide && query.includes('min-width'),
      media: query,
      removeEventListener(_type: string, listener: () => void) {
        widthListeners.delete(listener)
      },
    }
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
  const components: Record<string, () => React.ReactNode> = {
    'champ-select': ChampSelectScreen,
    ...(creates ? { 'create-lobby': CreateLobbyRouteComponent } : {}),
  }
  const screens = SCREENS.map((path) => {
    return createRoute({
      component: components[path] ?? createScreen(path),
      getParentRoute: () => {
        return connectedRoute
      },
      path,
    })
  })

  if (browser) {
    // As on the phone, where going back takes a moment
    history = createBrowserHistory()
    history.push('/connected/lobby')
    history.flush()
    history.push(url)
    history.flush()
  } else {
    history = createMemoryHistory({ initialEntries: ['/connected/lobby', url], initialIndex: 1 })
  }

  const router = createRouter({
    // As the app's (main.tsx)
    defaultViewTransition: {
      types: ({ fromLocation, pathChanged }) => {
        return fromLocation && pathChanged ? [] : false
      },
    },
    history,
    routeTree: rootRoute.addChildren([connectedRoute.addChildren(screens)]),
  })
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

async function goForward(): Promise<void> {
  await act(async () => {
    history.forward()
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
  writes = []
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

    if (method !== undefined && method !== LcuHttpMethod.GET) {
      if (path === LcuPaths.lobby.lobby) {
        writes.push(`${method} ${path}`)

        return Promise.resolve({ content: null, status: 200 })
      }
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
  history.destroy()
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

describe.each([
  ['memory', false],
  ['browser', true],
])('Back closes one level of Social at a time (%s history)', (_name, browser) => {
  async function openSocial(): Promise<void> {
    await act(async () => {
      useUiStore.getState().setSocialOpen(true)
    })
    await settle()
  }

  function readLevels() {
    const { isSocialOpen, openChat: chat } = useUiStore.getState()

    return { chat: chat.open, social: isSocialOpen }
  }

  test('the chat, then Social, then the screen', async () => {
    await openAt('/connected/create-lobby', { browser, phase: 'Lobby' })
    await openSocial()
    await openChat(AHRI.id)
    await write('one sec')

    await goBack()
    expect(readLevels()).toEqual({ chat: false, social: true })
    await goBack()
    expect(readLevels()).toEqual({ chat: false, social: false })
    expect(readScreen()).toBe('create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')

    await openChat(AHRI.id)
    expect(readField().value).toBe('one sec')
  })

  test('its own arrows leave nothing behind for Back', async () => {
    await openAt('/connected/create-lobby', { browser, phase: 'Lobby' })
    await openSocial()
    await openChat(AHRI.id)

    for (const levels of [{ chat: false, social: true }, { chat: false, social: false }]) {
      const back = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button[aria-label="Back"]')].at(-1)

      await act(async () => {
        back?.click()
      })
      await settle(400)
      expect(readLevels()).toEqual(levels)
    }

    expect(history.location.href).toBe('/connected/create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test('beside the screens, the chat and then the screen', async () => {
    await openAt('/connected/create-lobby', { browser, phase: 'Lobby', wide: true })
    await act(async () => {
      useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    })
    await settle()
    await goBack()
    expect(readLevels().chat).toBe(false)
    expect(readScreen()).toBe('create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test('after a match closed them, Back leaves champ select at once', async () => {
    await openAt('/connected/lobby', { browser })
    await openSocial()
    await openChat(AHRI.id)
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    expect(readScreen()).toBe('champ-select')

    await goBack()
    expect(readScreen()).toBe('lobby')
    expect(readLevels()).toEqual({ chat: false, social: false })
  })

  test.each([
    ['over the screens', false],
    ['beside the screens', true],
  ])('a match takes the place of the screen under them (%s)', async (_layout, wide) => {
    await openAt('/connected/create-lobby', { browser, phase: 'Lobby', wide })
    await openSocial()
    await openChat(AHRI.id)
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await settle(100)
    expect(readScreen()).toBe('champ-select')
    // Beside the screens the chat stays, and has its own Back
    expect(readLevels().chat).toBe(wide)

    if (wide) {
      await goBack()
      expect(readLevels().chat).toBe(false)
      expect(readScreen()).toBe('champ-select')
    }

    await goBack()
    expect(readScreen()).toBe('lobby')
    await act(async () => {
      history.forward()
    })
    await settle(400)
    expect(readScreen()).toBe('champ-select')
    expect(readLevels().chat).toBe(false)
  })

  test('a chat keeps its place and its Back through the two layouts', async () => {
    await openAt('/connected/create-lobby', { browser, phase: 'Lobby', wide: true })
    await act(async () => {
      useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    })
    await settle()
    await resize(false)
    expect(readLevels()).toEqual({ chat: true, social: true })
    await goBack()
    expect(readLevels()).toEqual({ chat: false, social: true })

    await openChat(AHRI.id)
    await resize(true)
    expect(readLevels().chat).toBe(true)
    await goBack()
    expect(readLevels().chat).toBe(false)
    expect(readScreen()).toBe('create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test('closed and opened again before the browser went back, it stays open with its level', async () => {
    await openAt('/connected/create-lobby', { browser, phase: 'Lobby' })
    await openSocial()
    await act(async () => {
      useUiStore.getState().setSocialOpen(false)
    })
    await act(async () => {
      useUiStore.getState().setSocialOpen(true)
    })
    await settle(100)
    expect(readLevels().social).toBe(true)

    await goBack()
    expect(readLevels().social).toBe(false)
    expect(readScreen()).toBe('create-lobby')
  })

  test.each([
    ['', false],
    [', with a match starting in it', true],
  ])('a chat beside the screens goes along to the next one, and Back closes it first%s', async (_name, hasMatch) => {
    await openAt('/connected/lobby', { browser, phase: 'Lobby', wide: true })
    await act(async () => {
      useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    })
    await settle()
    await act(async () => {
      history.push('/connected/create-lobby')
    })
    await settle(60)
    expect(readLevels().chat).toBe(true)

    await goBack()
    expect(readLevels().chat).toBe(false)
    expect(readScreen()).toBe('create-lobby')

    if (hasMatch) {
      await emit(LcuPaths.champSelect.session, SESSION)
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')
      expect(readScreen()).toBe('champ-select')
    }

    await goBack()
    expect(readScreen()).toBe('lobby')
    expect(readLevels().chat).toBe(false)

    // Forward gets there again, past the chat that was open in between
    await goForward()
    expect(readScreen()).toBe(hasMatch ? 'champ-select' : 'create-lobby')
    expect(readLevels().chat).toBe(false)
    expect(history.location.state.socialLevel ?? 0).toBe(0)
    const { href } = history.location

    await settle(100)
    expect(history.location.href).toBe(href)

    // Its own closed chat is ahead, with nothing after it
    await goForward()
    expect(history.location.href).toBe(href)
    expect(history.location.state.socialLevel ?? 0).toBe(0)

    await goBack()
    expect(readScreen()).toBe('lobby')
  })
})

describe.each([
  ['memory', false],
  ['browser', true],
])('the screen a lobby was created from, left behind champ select (%s history)', (_name, browser) => {
  const CREATE = `POST ${LcuPaths.lobby.lobby}`
  const LAYOUTS: [string, boolean, number][] = [
    ['over the screens', false, 1],
    ['beside the screens', true, 2],
  ]
  // Transitions between screens cut short by another one, which the browser reports as an AbortError
  let aborted = 0

  beforeEach(() => {
    let current: object | null = null

    aborted = 0
    vi.stubGlobal('CSS', {
      supports: () => {
        return true
      },
    })
    Reflect.set(document, 'startViewTransition', ({ update }: { update: () => Promise<void> }) => {
      const transition = {}

      aborted += current === null ? 0 : 1
      current = transition

      const updateCallbackDone = new Promise((resolve) => {
        setTimeout(resolve, 0)
      }).then(update)

      setTimeout(() => {
        current = current === transition ? null : current
      }, 200)

      return { updateCallbackDone }
    })
    transport.setState(LcuPaths.gameQueues.queues, [
      {
        category: 'PvP',
        description: 'Draft',
        gameMode: 'CLASSIC',
        id: 400,
        mapId: 11,
        queueAvailability: 'Available',
        type: 'NORMAL',
      },
    ])
  })

  afterEach(() => {
    Reflect.deleteProperty(document, 'startViewTransition')
  })

  async function press(name: string): Promise<void> {
    const button = [...document.querySelectorAll('button')].find(({ textContent }) => {
      return textContent === name
    })

    if (!button || button.disabled) {
      throw new Error(`No button to press: ${name}`)
    }

    await act(async () => {
      button.click()
    })
    await settle(60)
  }

  // Category, mode and queue, up to its Confirm
  async function openConfirm(wide = false): Promise<void> {
    await openAt('/connected/create-lobby', { browser, creates: true, phase: 'Lobby', wide })
    await press('Next')
    await press('Next')
  }

  async function enterChampSelect(session: object = SESSION): Promise<void> {
    await emit(LcuPaths.champSelect.session, session)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await settle(400)
  }

  // As the player gets there: creates the lobby, opens Social and a chat, and the match starts
  async function playFromCreate(wide: boolean): Promise<void> {
    await openConfirm(wide)
    await press('Confirm')
    await settle(300)
    expect(writes).toEqual([CREATE])
    expect(readScreen()).toBe('lobby')
    await openChat(AHRI.id)
    await enterChampSelect()
    expect(readScreen()).toBe('champ-select')
    writes = []
    aborted = 0
  }

  describe.each(LAYOUTS)('with Social %s', (_layout, wide, backs) => {
    test.each(['one at a time', 'at once'])('Back gets to champ select again, not to it (%s)', async (pace) => {
      await playFromCreate(wide)

      for (let back = 0; back < backs; back += 1) {
        await act(async () => {
          history.back()
        })
        await settle(pace === 'at once' ? 0 : 400)
      }

      await settle(400)
      expect(readScreen()).toBe('champ-select')
      expect(history.location.href).toBe('/connected/champ-select')
      expect(useUiStore.getState().openChat.open).toBe(false)
      expect(aborted).toBe(0)
      expect(writes).toEqual([])

      // Nor is the player kept there
      await goBack()
      expect(readScreen()).toBe('lobby')
      await settle(400)
      expect(readScreen()).toBe('lobby')
    })

    test('once champ select is over, a lobby can be created again', async () => {
      await playFromCreate(wide)

      for (let back = 0; back < backs; back += 1) {
        await goBack()
      }

      await emit(LcuPaths.champSelect.session, null)
      await emit(LcuPaths.gameflow.phase, 'Lobby')
      await settle(400)
      expect(readScreen()).toBe('lobby')

      await act(async () => {
        history.push('/connected/create-lobby')
      })
      await settle(400)
      await press('Next')
      await press('Next')
      await press('Confirm')
      expect(writes).toEqual([CREATE])
    })
  })

  // As on an iPad: the lobby's entry with the chat is gone over to the one under it, the same screen again
  test.each([
    ['one at a time', 400],
    ['at once', 0],
  ])('two Backs over a chat closed since, and Forward, cut no transition short (%s)', async (_pace, gap) => {
    await openAt('/connected/lobby', { browser, phase: 'Lobby', wide: true })
    await act(async () => {
      useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    })
    await settle(100)
    await act(async () => {
      history.push('/connected/create-lobby')
    })
    await settle(300)
    await enterChampSelect()
    expect(readScreen()).toBe('champ-select')
    aborted = 0

    for (let back = 0; back < 2; back += 1) {
      await act(async () => {
        history.back()
      })
      await settle(gap)
    }

    await settle(300)
    expect(readScreen()).toBe('lobby')
    expect(history.location.state.socialLevel ?? 0).toBe(0)
    await goForward()
    expect(readScreen()).toBe('champ-select')
    expect(useUiStore.getState().openChat.open).toBe(false)
    expect(aborted).toBe(0)
  })

  test('a chat opened over it leaves it no way back either', async () => {
    await openConfirm(true)
    await act(async () => {
      useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    })
    await settle()
    await press('Confirm')
    await settle(300)
    expect(readScreen()).toBe('lobby')
    await enterChampSelect()

    await goBack()
    expect(readScreen()).toBe('champ-select')
    await goBack()
    expect(readScreen()).toBe('champ-select')
    await settle(400)
    expect(history.location.state.socialLevel ?? 0).toBe(0)
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test.each<[string, string[], string[]]>([
    ['nothing changes', [], [CREATE]],
    ['a search starts', ['Matchmaking'], [CREATE]],
    ['champ select starts', ['ChampSelect'], []],
    ['champ select starts and is over', ['ChampSelect', 'Lobby'], []],
  ])('a Confirm held by the client while %s', async (_change, phases, sent) => {
    await openConfirm()
    delays.set(LcuPaths.gameflow.phase, 200)
    await press('Confirm')
    expect(writes).toEqual([])

    for (const phase of phases) {
      await emit(LcuPaths.gameflow.phase, phase)
    }

    await settle(300)
    expect(writes).toEqual(sent)
  })

  // Nobody says whether the answer or the event is the newer one
  test.each<[string, unknown, string | null, string[]]>([
    ['champ select, and an event of the check before it', 'ChampSelect', 'ReadyCheck', []],
    ['no phase', {}, null, []],
    ['the lobby, and an event of the search', 'Lobby', 'Matchmaking', [CREATE]],
  ])('a Confirm answered with %s', async (_answer, answer, event, sent) => {
    await openConfirm()
    transport.setState(LcuPaths.gameflow.phase, answer)
    delays.set(LcuPaths.gameflow.phase, 200)
    await press('Confirm')

    if (event !== null) {
      await emit(LcuPaths.gameflow.phase, event)
    }

    await settle(300)
    expect(writes).toEqual(sent)
  })

  test('a Confirm in a champ select not heard of yet creates nothing, and goes there', async () => {
    await openConfirm()
    transport.setState(LcuPaths.champSelect.session, SESSION)
    transport.mockGameflowPhase('ChampSelect')
    await press('Confirm')
    await settle(400)
    expect(writes).toEqual([])
    expect(readScreen()).toBe('champ-select')
  })

  test('nor does one while the client skips champ select, which says so', async () => {
    await openConfirm()
    await enterChampSelect({ ...SESSION, skipChampionSelect: true })
    await press('Confirm')
    await press('Confirm')
    expect(writes).toEqual([])
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(i18n.t('createLobby.createError'))
  })
})

describe('the lost connection notice', () => {
  function findSearch(): HTMLInputElement | null {
    return document.querySelector(`input[aria-label="${i18n.t('social.search')}"]`)
  }

  function findNotice(): Element | null | undefined {
    return document.querySelector('[role="alertdialog"]')
  }

  test.each([
    ['beside the screens', true, 'en', 'Disconnected. Your friends will be back when the connection is.'],
    ['over the screens', false, 'es', 'Sin conexión. Tus amigos volverán cuando vuelva la conexión.'],
  ])('blocks everything until closed, then Social is disconnected (%s)', async (_name, wide, language, disconnected) => {
    await i18n.changeLanguage(language)
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide })
    await act(async () => {
      useUiStore.getState().setSocialOpen(true)
    })
    await settle()
    expect(findSearch()?.closest('[inert]')).toBeNull()

    loseConnection()
    await settle()
    expect(findNotice()?.closest('[inert]')).toBeNull()
    expect(findNotice()?.closest('[data-overlays]')).toBeNull()
    expect(findSearch()?.closest('[inert]')).not.toBeNull()
    expect(document.querySelector('main')?.closest('[inert]')).not.toBeNull()
    // Nothing says there are no friends
    expect(document.body.textContent).not.toContain(i18n.t('social.empty'))

    await closeLostModal()
    expect(findNotice()).toBeNull()
    expect(findSearch()?.closest('[inert]')).toBeNull()
    expect(findSearch()?.disabled).toBe(true)
    expect(document.body.textContent).toContain(disconnected)
    expect(document.body.textContent).not.toContain(i18n.t('social.empty'))

    await reconnect()
    expect(findSearch()?.disabled).toBe(false)
    expect(document.body.textContent).toContain('Ahri')

    // The next one blocks again
    loseConnection()
    await settle()
    expect(findNotice()).not.toBeNull()
    expect(findSearch()?.closest('[inert]')).not.toBeNull()
  })

  test.each([
    ['narrower', true],
    ['wider', false],
  ])('still blocks everything in a window made %s', async (_name, wide) => {
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide })
    await openChat(AHRI.id)
    loseConnection()
    await settle()
    await resize(!wide)

    expect(findSearch()?.closest('[inert]')).not.toBeNull()
    expect(readField().closest('[inert]')).not.toBeNull()
    expect(document.querySelector('main')?.closest('[inert]')).not.toBeNull()
    expect(findNotice()?.closest('[inert]')).toBeNull()
    expect(findNotice()?.closest('[aria-hidden="true"]')).toBeNull()
    expect(findNotice()?.contains(document.activeElement)).toBe(true)

    await reconnect()
    await settle(300)
    expect(findNotice()).toBeNull()
    expect(readField().closest('[inert], [aria-hidden="true"]')).toBeNull()
  })

  test('closing it closes the chat, keeps its draft, and Back still goes one level at a time', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
    await openChat(AHRI.id)
    await write('one sec')
    loseConnection()
    await closeLostModal()
    expect(useUiStore.getState()).toMatchObject({ isSocialOpen: true, openChat: { open: false } })

    await goBack()
    expect(useUiStore.getState().isSocialOpen).toBe(false)
    expect(readScreen()).toBe('lobby')

    await reconnect()
    await openChat(AHRI.id)
    expect(readField().value).toBe('one sec')
  })

  test('back on its own, it unblocks without closing the chat', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })
    await openChat(AHRI.id)
    loseConnection()
    await settle()
    await reconnect()
    await settle(300)

    expect(findNotice()).toBeNull()
    expect(readField().closest('[inert]')).toBeNull()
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
