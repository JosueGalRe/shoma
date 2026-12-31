import { Match, render, Switch } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'

import { LcuHttpMethod, type LcuHttpMethodValue, LcuPaths, type LcuResult } from '@shoma/protocol-contract'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ChatButton } from '@/components/layout/chat-button'
import { gameflowPhaseDescriptor, readyCheckDescriptor } from '@/core/lcu/queries'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import {
  type AppScreen,
  initNavigationHistory,
  type NavigationHistoryState,
  pathToScreen,
  resetNavigationForTest,
  screenToPath,
  useNavigationStore,
} from '@/core/navigation'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useRelayStore } from '@/core/state/relay-store'
import { useSessionStore } from '@/core/state/session-store'
import { initialUiStoreState, useUiStore } from '@/core/state/ui-store'
import { useChampSelect } from '@/features/champ-select'
import { i18n, useTranslation } from '@/i18n'
import { ConnectedShell } from '@/screens/connected/connected-shell'
import { CreateLobbyScreen } from '@/screens/create-lobby/create-lobby-screen'
import { LobbyMemberSheet } from '@/screens/lobby/components/lobby-member-sheet'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

const AHRI = { availability: 'chat', gameName: 'Ahri', gameTag: 'LAN', id: 'ahri@pvp', puuid: 'ahri', summonerId: 1 }
const BRAUM = { availability: 'chat', gameName: 'Braum', gameTag: 'LAN', id: 'braum@pvp', puuid: 'braum', summonerId: 2 }

const SESSION = {
  actions: [],
  myTeam: [],
  theirTeam: [],
  timer: { adjustedTimeLeftInPhase: 30_000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
}

let dispose: (() => void) | null = null
let queryClient: QueryClient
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
      return () => {
        return transport
      }
    },
  }
})

async function settle(ms = 20): Promise<void> {
  flush()

  await new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

  flush()
}

async function flushMicrotasks(): Promise<void> {
  flush()
  await Promise.resolve()
  flush()
}

async function emit(path: string, content: unknown, status?: number): Promise<void> {
  transport.emitUpdate(path, content, status)
  flush()
  await settle()
}

function parseScreenUrl(url: string): AppScreen {
  const parsed = new URL(url, 'http://localhost')

  if (parsed.pathname === '/connected/select-position') {
    return {
      screen: 'select-position',
      slot: parsed.searchParams.get('slot') === 'second' ? 'second' : 'first',
    }
  }

  return pathToScreen(parsed.pathname)
}

function readCurrentPath(): string {
  return screenToPath(useNavigationStore.getState().screen)
}

function readHistorySocialLevel(): number {
  const { state } = globalThis.history

  if (state && typeof state === 'object') {
    const level = Reflect.get(state, 'socialLevel')

    if (typeof level === 'number') {
      return level
    }
  }

  return 0
}

function findSearch(): HTMLInputElement | null {
  return document.querySelector(`input[aria-label="${i18n.t('social.search')}"]`)
}

function findDialog(): HTMLElement | null {
  return document.querySelector('[role="alertdialog"]')
}

function readHidden(): Element | null | undefined {
  return document.activeElement?.closest('[inert], [aria-hidden="true"], [data-closed]')
}

function findSocialButton(): HTMLElement | null {
  return document.querySelector('main button[aria-haspopup="dialog"]')
}

function findAnswer(key: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find(({ textContent }) => {
    return textContent === i18n.t(key)
  })
}

function createReadyCheck(timer: number, { playerResponse = 'None', state = 'InProgress' } = {}) {
  return { playerResponse, state, timer }
}

function readRing(): Element[] {
  const ring = findDialog()?.querySelector('svg')?.parentElement

  return [...(ring?.children ?? [])].slice(1)
}

function createTurn(type: 'ban' | 'pick', seconds: number, { id = 1, isInProgress = true } = {}) {
  return {
    ...SESSION,
    actions: [[{ actorCellId: 0, championId: 0, completed: false, id, isInProgress, type }]],
    localPlayerCellId: 0,
    myTeam: [{ cellId: 0, championId: 0 }],
    timer: { adjustedTimeLeftInPhase: seconds * 1000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
  }
}

async function openSocial(): Promise<void> {
  useUiStore.getState().setSocialOpen(true)
  flush()
  await settle()
}

function readLevels(): { chat: boolean; social: boolean } {
  const { isSocialOpen, openChat: chat } = useUiStore.getState()

  return { chat: chat.open, social: isSocialOpen }
}

async function press(name: string): Promise<void> {
  const button = [...document.querySelectorAll('button')].find(({ textContent }) => {
    return textContent === name
  })

  if (!button || button.disabled) {
    throw new Error(`No button to press: ${name}`)
  }

  button.click()
  flush()
  await settle(60)
}

async function enterChampSelect(session: object = SESSION): Promise<void> {
  await emit(LcuPaths.champSelect.session, session)
  await emit(LcuPaths.gameflow.phase, 'ChampSelect')
  await settle(400)
}

// Category, mode and queue, up to its Confirm
async function openConfirm(wide = false): Promise<void> {
  await openAt('/connected/create-lobby', { creates: true, phase: 'Lobby', wide })
  await press('Next')
  await press('Next')
}

// Shown, with the focus and nothing over it
async function expectSocial(hasChat: boolean): Promise<void> {
  expect(useUiStore.getState()).toMatchObject({ isSocialOpen: true, openChat: { open: hasChat } })
  expect((hasChat ? readField() : findSearch())?.closest('[role="dialog"]')?.contains(document.activeElement)).toBe(true)
  expect(readHidden()).toBeNull()
  expect(readHistorySocialLevel()).toBe(hasChat ? 2 : 1)

  if (hasChat) {
    expect(readField().value).toBe('one sec')
  }
}

function isReady(key: string): boolean {
  const answer = findAnswer(key)

  return answer?.disabled === false && answer.getAttribute('aria-disabled') !== 'true'
}

// With the keyboard, from wherever it was
async function choose(key: string): Promise<void> {
  findAnswer(key)?.focus()
  flush()
  await pressEnter()
}

function rejectDisconnectedRequest(_path: string, _method?: LcuHttpMethodValue, _body?: unknown): Promise<LcuResult> {
  return Promise.reject(new Error('disconnected'))
}

async function pressEscape(): Promise<void> {
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }))
  flush()
  await settle(400)
}

// As the browser does with the button that has the focus
async function pressEnter(): Promise<void> {
  const focused = document.activeElement

  if (focused instanceof HTMLButtonElement && !focused.closest('[inert]')) {
    focused.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }))
    focused.click()
    flush()
  }

  await settle(400)
}

// The real sheet of a party member, opened from the screen
function PartyScreen() {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = createSignal(false)

  return (
    <main>
      <ChatButton />

      <button
        aria-label={t('lobby.memberMenu.promote')}
        type="button"
        onClick={() => {
          setIsOpen(true)
        }}
      />

      <LobbyMemberSheet
        member={null}
        open={isOpen()}
        onKick={() => {}}
        onOpenChange={setIsOpen}
        onPromote={() => {}}
        onSetInvitePrivilege={() => {}}
      />
    </main>
  )
}

function ChampSelectScreen() {
  useChampSelect()

  return <main>champ-select</main>
}

function ConnectedTestHarness(props: { creates: boolean; party: boolean }) {
  useLcuCacheClear()

  const navigation = useNavigationStore()

  return (
    <ConnectedShell>
      <Switch fallback={<main>{navigation.screen.screen}</main>}>
        <Match when={navigation.screen.screen === 'champ-select'}>
          <ChampSelectScreen />
        </Match>

        <Match when={props.creates && navigation.screen.screen === 'create-lobby'}>
          <CreateLobbyScreen />
        </Match>

        <Match when={props.party && navigation.screen.screen === 'lobby'}>
          <PartyScreen />
        </Match>
      </Switch>
    </ConnectedShell>
  )
}

let isWide = false
const widthListeners = new Set<() => void>()

async function resize(wide: boolean): Promise<void> {
  isWide = wide

  widthListeners.forEach((listener) => {
    listener()
  })

  flush()
  await settle(400)
}

async function openAt(url: string, { creates = false, party = false, phase = 'ReadyCheck', wide = false } = {}): Promise<void> {
  isWide = wide
  widthListeners.clear()

  vi.stubGlobal('matchMedia', (query: string) => {
    return {
      addEventListener(_type: string, listener: () => void) {
        widthListeners.add(listener)
      },
      get matches() {
        return isWide && query.includes('min-width')
      },
      media: query,
      removeEventListener(_type: string, listener: () => void) {
        widthListeners.delete(listener)
      },
    }
  })

  transport.mockGameflowPhase(phase)

  const initialScreen = parseScreenUrl(url)
  const lobbyEntry: NavigationHistoryState = {
    index: 0,
    screen: { screen: 'lobby' },
    shomaNav: true,
    socialLevel: 0,
  }
  const initialEntry: NavigationHistoryState = {
    index: 1,
    screen: initialScreen,
    shomaNav: true,
    socialLevel: 0,
  }

  resetNavigationForTest({ pairingCode: undefined, screen: { screen: 'lobby' } })
  initNavigationHistory()
  globalThis.history.replaceState(lobbyEntry, '', '/')
  globalThis.history.pushState(initialEntry, '', '/')

  useNavigationStore.setState({
    historyIndex: 1,
    historySocialLevel: 0,
    screen: initialScreen,
  })

  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  const container = document.createElement('div')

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
          <ConnectedTestHarness creates={creates} party={party} />
        </RelayClientContext>
      </QueryClientProvider>
    )
  }, container)

  flush()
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
  const field = readField()

  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await flushMicrotasks()
}

async function openChat(id: string): Promise<void> {
  useUiStore.getState().setSocialOpen(true)
  useUiStore.getState().setOpenChat({ id, kind: 'friend', open: true })
  flush()
  await settle()
}

// The League client comes back with this account while Conduit keeps the session
async function signInto(puuid: string): Promise<void> {
  useRelayStore.getState().lose('client-closed')
  flush()
  transport.setState(LcuPaths.summoner.currentSummoner, { gameName: puuid, puuid, summonerId: 9 })
  useRelayStore.getState().setConnected()
  flush()
  await settle()
}

function loseConnection(): void {
  useRelayStore.getState().lose('pc')
  flush()
}

async function reconnect(): Promise<void> {
  useRelayStore.getState().setConnected()
  flush()
  await settle(60)
}

async function closeLostModal(): Promise<void> {
  const close = [...document.querySelectorAll('button')].find((button) => {
    return button.textContent === i18n.t('common.close')
  })

  close?.click()
  flush()
  await settle(400)
}

async function goBack(): Promise<void> {
  globalThis.history.back()
  await settle(400)
}

async function goForward(): Promise<void> {
  globalThis.history.forward()
  await settle(400)
}

async function submit(): Promise<void> {
  readField().form?.requestSubmit()
  await flushMicrotasks()
}

async function answerSend(index: number, status = 200): Promise<void> {
  sends[index]?.settle(status)
  flush()
  await settle()
}

beforeEach(async () => {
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

  const baseRequest = transport.request.bind(transport)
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

    const answer = baseRequest(path, method, body)

    return new Promise((resolve, reject) => {
      pending.add(reject)

      setTimeout(
        () => {
          pending.delete(reject)
          resolve(answer)
        },
        delays.get(path) ?? 0,
      )
    })
  }

  transport.cancelPending = () => {
    pending.forEach((reject) => {
      reject(new Error('cancelled'))
    })

    pending.clear()
  }

  onlineManager.setOnline(true)
  useUiStore.setState(initialUiStoreState)
  useSessionStore.getState().setConnectionCode('111111')
  useRelayStore.setState({ code: '111111', status: 'connected' })
})

afterEach(() => {
  onlineManager.setOnline(true)
  useRelayStore.getState().disconnect()
  flush()
  dispose?.()
  dispose = null
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('received lobby invitations', () => {
  const path = LcuPaths.lobby.receivedInvitations
  const invite = { fromSummonerName: 'Pilot', gameConfig: { gameMode: 'Swiftplay' }, invitationId: 'first' }
  const next = { ...invite, fromSummonerName: 'Scout', invitationId: 'second' }
  const answers = 'button[aria-label="Accept"], button[aria-label="Decline"]'

  beforeEach(() => {
    const request = transport.request.bind(transport)

    transport.setState(path, [invite])

    transport.request = (url, method, body) => {
      if (url.startsWith(`${path}/`) && method === LcuHttpMethod.POST) {
        writes.push(`${method} ${url}`)
        transport.setState(path, [])

        return Promise.resolve({ content: null, status: 204 })
      }

      return request(url, method, body)
    }
  })

  function expectHidden() {
    expect(document.body.textContent).not.toContain('invited you to')
    expect(document.querySelectorAll(answers)).toHaveLength(0)
    expect(writes).toEqual([])
  }

  test('localizes missing invitation details when switching language with a toast open', async () => {
    transport.setState(path, [{ gameConfig: { mapId: 11 }, invitationId: 'first' }])
    await openAt('/connected/lobby', { phase: 'Lobby' })
    expect(document.body.textContent).toContain('Unknown player invited you to Map 11')

    await i18n.changeLanguage('es')
    await settle(260)
    expect(document.body.textContent).toContain('Un jugador desconocido te invitó a Mapa 11')
    expect(document.querySelector('button[aria-label="Aceptar"]')).not.toBeNull()
  })

  test('a failed answer shows an error, then restores the invite for a retry', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })

    const request = transport.request.bind(transport)

    transport.request = (url, method, body) => {
      if (url.startsWith(`${path}/`) && method === LcuHttpMethod.POST) {
        transport.request = request

        return Promise.resolve({ content: null, status: 500 })
      }

      return request(url, method, body)
    }

    document.querySelector<HTMLButtonElement>(answers)?.click()
    await settle(260)
    expect(document.body.textContent).toContain(i18n.t('errors.generic'))
    expect(document.querySelectorAll(answers)).toHaveLength(0)

    document.querySelector<HTMLButtonElement>('[role="status"] button[aria-label="Close"]')?.click()
    await settle(260)
    expect(document.body.textContent).not.toContain(i18n.t('errors.generic'))
    expect(document.body.textContent).toContain('Pilot invited you to Swiftplay')
    expect(document.querySelectorAll(answers)).toHaveLength(2)

    document.querySelector<HTMLButtonElement>(answers)?.click()
    await settle(260)
    expect(writes).toEqual([`POST ${path}/first/accept`])
    expect(document.querySelectorAll(answers)).toHaveLength(0)
  })

  test('a cache read of champ select invalidates the tap even if ReadyCheck returns before dispatch', async () => {
    await openAt('/connected/lobby', { phase: 'ReadyCheck' })

    const pending = Promise.withResolvers<LcuResult>()
    const request = transport.request.bind(transport)
    const { queryKey } = gameflowPhaseDescriptor
    let held = false

    transport.request = (url, method, body) => {
      if (url === path) {
        held = true
        transport.request = request

        return pending.promise
      }

      return request(url, method, body)
    }

    document.querySelector<HTMLButtonElement>(answers)?.click()
    flush()

    await settle()
    expect(held).toBe(true)
    transport.mockGameflowPhase('ChampSelect')

    await queryClient.invalidateQueries({ exact: true, queryKey })
    flush()

    expect(queryClient.getQueryData(queryKey)).toBe('ChampSelect')
    transport.mockGameflowPhase('ReadyCheck')

    await queryClient.invalidateQueries({ exact: true, queryKey })
    flush()

    expect(queryClient.getQueryData(queryKey)).toBe('ReadyCheck')
    pending.resolve({ content: [invite], status: 200 })
    await settle(100)
    expect(writes).toEqual([])
    expect(document.querySelectorAll(answers)).toHaveLength(2)
  })

  test.each([true, false])('private phase still closes the invite, list GET fails first: %s', async (first) => {
    await openAt('/connected/lobby', { phase: 'Lobby' })

    const phase = Promise.withResolvers<LcuResult>()
    const list = Promise.withResolvers<LcuResult>()
    const request = transport.request.bind(transport)
    const { queryKey } = gameflowPhaseDescriptor
    const held = new Map<string, Promise<LcuResult>>([
      [LcuPaths.gameflow.phase, phase.promise],
      [path, list.promise],
    ])

    transport.request = (url, method, body) => {
      const answer = held.get(url)

      held.delete(url)

      return answer ?? request(url, method, body)
    }

    document.querySelector<HTMLButtonElement>(answers)?.click()
    flush()

    expect(held.size).toBe(0)
    transport.mockGameflowPhase('ChampSelect')

    const block = () => {
      phase.resolve({ content: 'ChampSelect', status: 200 })
    }
    const fail = () => {
      list.reject(new Error('invitation read failed'))
    }

    if (first) {
      fail()
      await settle()
      block()
    } else {
      block()
      await settle()
      fail()
    }

    await settle(260)
    expect(queryClient.getQueryData(queryKey)).toBe('ChampSelect')
    expectHidden()
    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await settle()
    expect(document.querySelectorAll(answers)).toHaveLength(2)
  })

  test('champ select removes the focused invitation before its exit animation finishes', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })

    const buttons = [...document.querySelectorAll<HTMLButtonElement>(answers)]
    const [button] = buttons

    expect(buttons).toHaveLength(2)
    button?.focus()
    expect(document.activeElement).toBe(button)

    const exit = Promise.withResolvers<void>()
    const toast = button?.closest('[role="status"]')

    expect(toast?.textContent).toContain('Pilot invited')

    if (!toast) {
      throw new Error('Missing toast element')
    }

    // Keep the 200ms CSS exit pending in jsdom.
    Object.defineProperty(toast, 'getAnimations', {
      value: () => {
        return [{ finished: exit.promise, playState: 'running' }]
      },
    })

    try {
      transport.emitUpdate(LcuPaths.gameflow.phase, 'ChampSelect')
      flush()

      await settle(0)
      expect(queryClient.getQueryData(gameflowPhaseDescriptor.queryKey)).toBe('ChampSelect')

      for (const element of buttons) {
        expect(element.isConnected).toBe(false)
      }

      button?.focus()
      button?.click()
      expect(document.activeElement).not.toBe(button)
      expectHidden()
    } finally {
      exit.resolve()
    }

    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await settle()
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    expect(document.body.textContent).toContain('Pilot invited you to Swiftplay')
    expect(writes).toEqual([])
  })

  test('no invitation or answers when opening directly in champ select', async () => {
    transport.mockChampSelectSession({ ...SESSION, gameMode: 'CHERRY' })
    await openAt('/connected/champ-select', { phase: 'ChampSelect' })

    expect(readScreen()).toBe('champ-select')
    expectHidden()
  })

  test.each(['GameStart', 'InProgress', 'Reconnect'])('ignores late invitations on the lobby screen in %s', async (phase) => {
    await openAt('/connected/lobby', { phase })
    await emit(path, [next])
    expect(readScreen()).toBe('lobby')
    expectHidden()
  })

  test('the phase must be known, and an old lobby read cannot undo champ select', async () => {
    delays.set(LcuPaths.gameflow.phase, 200)
    await openAt('/connected/lobby', { phase: 'Lobby' })
    expectHidden()
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await settle(250)
    expectHidden()
  })

  test('withdraws both buttons before navigation and only restores current invitations once', async () => {
    delays.set(LcuPaths.champSelect.session, 800)
    await openAt('/connected/lobby', { phase: 'Lobby' })
    expect(document.body.textContent).toContain('Pilot invited you to Swiftplay')
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await settle(260)
    expect(readScreen()).toBe('lobby')
    expectHidden()
    await emit(path, [invite, next])
    await emit(LcuPaths.gameflow.phase, 'GameStart')
    await emit(LcuPaths.gameflow.phase, 'InProgress')
    await emit(LcuPaths.gameflow.phase, 'Reconnect')
    expectHidden()
    transport.setState(path, [{ ...invite, state: 'Expired' }, { ...invite, canAcceptInvitation: false }, next])
    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await settle(80)
    expect(document.body.textContent).not.toContain('Pilot invited')
    expect(document.body.textContent).toContain('Scout invited you to Swiftplay')
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    await emit(path, [next, next])
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    expect(writes).toEqual([])
  })

  test('an expired invitation stays gone when a delayed read arrives', async () => {
    delays.set(path, 200)
    await openAt('/connected/lobby', { phase: 'Lobby' })
    await emit(path, [])
    await settle(250)
    expectHidden()
  })

  test.each(['None', 'Matchmaking', 'ReadyCheck', 'WaitingForStats', 'PreEndOfGame', 'EndOfGame'])(
    'keeps invitations outside the match in %s',
    async (phase) => {
      await openAt('/connected/lobby', { phase })
      expect(document.body.textContent).toContain('Pilot invited you to Swiftplay')
      expect(document.querySelectorAll(answers)).toHaveLength(2)
    },
  )

  test('does not replay an offline click when back in the lobby', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })

    const button = document.querySelector<HTMLButtonElement>(answers)

    expect(button).not.toBeNull()

    try {
      onlineManager.setOnline(false)
      button?.click()
      flush()

      await settle()
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')
      await emit(LcuPaths.gameflow.phase, 'Lobby')
    } finally {
      onlineManager.setOnline(true)
      flush()
    }

    await settle(100)
    expect(writes).toEqual([])
  })

  test('waits for the phase again after losing the relay in a lobby', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    loseConnection()
    await settle(260)
    expectHidden()
    transport.mockGameflowPhase('InProgress')
    delays.set(LcuPaths.gameflow.phase, 200)
    await reconnect()
    expectHidden()
    await settle(250)
    expectHidden()
  })

  describe.each(['Accept', 'Decline'])('%s', (answer) => {
    async function openInvite() {
      await openAt('/connected/lobby', { phase: 'Lobby' })

      const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${answer}"]`)

      if (!button) {
        throw new Error(`Missing ${answer}`)
      }

      return button
    }

    test('sends exactly one answer in a lobby', async () => {
      const button = await openInvite()

      button.click()
      button.click()
      flush()

      await settle(100)
      expect(writes).toEqual([`POST ${path}/first/${answer.toLowerCase()}`])
    })

    test('a click after the event but before Solid renders does nothing', async () => {
      const button = await openInvite()

      transport.emitUpdate(LcuPaths.gameflow.phase, 'ChampSelect')
      button.click()
      flush()

      await settle(100)
      expect(writes).toEqual([])
    })

    test('a pending answer cannot outlive a trip through champ select', async () => {
      const button = await openInvite()

      delays.set(LcuPaths.gameflow.phase, 200)

      button.click()
      flush()

      await settle()
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')
      await emit(LcuPaths.gameflow.phase, 'Lobby')
      await settle(500)
      expect(writes).toEqual([])
      expect(document.querySelectorAll(answers)).toHaveLength(2)
    })
  })
})

describe('the match starts', () => {
  test.each(['/connected/select-position?slot=first', '/connected/create-lobby', '/connected/quick-play', '/connected/lobby'])(
    'opens champ select from %s',
    async (url) => {
      await openAt(url)
      await emit(LcuPaths.champSelect.session, SESSION)
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')

      expect(readScreen()).toBe('champ-select')
      expect(readCurrentPath()).toBe('/connected/champ-select')
      expect(globalThis.location.pathname).toBe('/')
    },
  )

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
    useRelayStore.getState().lose('pc')
    flush()
    transport.mockGameflowPhase('ChampSelect')
    transport.mockChampSelectSession({ ...SESSION, skipChampionSelect: skips })
    delays.set(LcuPaths.champSelect.session, 60)
    useRelayStore.getState().setConnected()
    flush()
    await settle(30)
    expect(readScreen()).toBe('quick-play')
    await settle(100)
    expect(readScreen()).toBe(screen)
  })

  test('live, opens at once though the session is loading', async () => {
    await openAt('/connected/lobby')
    delays.set(LcuPaths.champSelect.session, 10_000)
    useRelayStore.getState().lose('pc')
    flush()
    useRelayStore.getState().setConnected()
    flush()
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
  })

  test('going back does not reopen it, and the next match still does', async () => {
    await openAt('/connected/select-position?slot=first')
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    globalThis.history.back()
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
    flush()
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

  test('a presence refresh preserves scroll until a new message arrives', async () => {
    const path = LcuPaths.social.conversationMessages(AHRI.id)
    const message = { body: 'hello', fromPuuid: 'ahri', id: '1', timestamp: 1, type: 'chat' }

    await emit(path, [message])
    const list = readField().closest('[role="dialog"]')?.querySelector('ol')?.parentElement

    if (!list) {
      throw new Error('No chat message list')
    }

    Object.defineProperty(list, 'scrollHeight', { value: 600 })
    list.scrollTop = 120
    list.dispatchEvent(new Event('scroll'))
    await emit(LcuPaths.social.friends, [{ ...AHRI, availability: 'away' }, BRAUM])
    expect(list.scrollTop).toBe(120)

    await emit(path, [message, { ...message, body: 'again', id: '2' }])
    expect(list.scrollTop).toBe(600)
  })

  test('each chat keeps its own, from the first frame', async () => {
    await write('for Ahri')

    // Right at the commit that names Braum, before anything else runs
    useUiStore.getState().setOpenChat({ id: BRAUM.id, kind: 'friend', open: true })
    flush()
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

    useUiStore.getState().setSocialOpen(false)
    flush()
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
    useRelayStore.getState().lose('pc')
    flush()
    useRelayStore.getState().setConnected()
    flush()
    await settle()
    expect(readField().value).toBe('hello')

    await signInto('other')
    expect(readField().value).toBe('')
    await signInto('me')
    expect(readField().value).toBe('hello')

    useRelayStore.getState().disconnect()
    useRelayStore.getState().connect('111111')
    useRelayStore.getState().setConnected()
    flush()
    expect(readField().value).toBe('')
  })

  test('back from a lost connection, shows and sends nothing until the client says whose it is', async () => {
    await write('secret')
    useRelayStore.getState().lose('client-closed')
    flush()
    expect(readField().value).toBe('')
    expect(readField().disabled).toBe(true)

    transport.setState(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    delays.set(LcuPaths.summoner.currentSummoner, 60)
    useRelayStore.getState().setConnected()
    flush()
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

    useRelayStore.getState().lose('client-closed')
    flush()
    transport.setState(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    transport.setState(path, [])
    delays.set(path, 100)
    useRelayStore.getState().setConnected()
    flush()
    expect(document.body.textContent).not.toContain('old secret')
    await settle(50)
    expect(document.body.textContent).not.toContain('old secret')
  })

  test('without an identity it waits, and works as soon as the client says it', async () => {
    transport.setState(LcuPaths.summoner.currentSummoner, null, 404)
    useRelayStore.getState().lose('client-closed')
    flush()
    useRelayStore.getState().setConnected()
    flush()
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
    transport.setState(path, [{ body: 'new talk', fromPuuid: 'ahri', id: '3', timestamp: 1, type: 'chat' }])
    transport.emitUpdate(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    flush()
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
    void queryClient.invalidateQueries({ queryKey: ['lcu', 'summoner'] })
    await flushMicrotasks()
    await emit(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    await settle(100)

    expect(readField().value).toBe('')
  })

  test.each([
    [
      'the account changes',
      () => {
        transport.emitUpdate(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
      },
    ],
    [
      'the connection drops and another account is back',
      () => {
        useRelayStore.getState().lose('client-closed')
        transport.setState(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
        useRelayStore.getState().setConnected()
      },
    ],
    [
      'the player signs out',
      () => {
        transport.emitUpdate(LcuPaths.summoner.currentSummoner, null, 404)
      },
    ],
  ])("a first message doesn't leave if %s while its conversation opens", async (_case, change) => {
    await emit(LcuPaths.social.conversations, [])
    await write('mine')
    delays.set(LcuPaths.social.conversations, 60)
    await submit()
    change()
    await flushMicrotasks()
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

describe('Back closes one level of Social at a time', () => {
  test('the chat, then Social, then the screen', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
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
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
    await openSocial()
    await openChat(AHRI.id)

    for (const levels of [
      { chat: false, social: true },
      { chat: false, social: false },
    ]) {
      const back = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button[aria-label="Back"]')].at(-1)

      back?.click()
      flush()
      await settle(400)
      expect(readLevels()).toEqual(levels)
    }

    expect(readCurrentPath()).toBe('/connected/create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test('beside the screens, the chat and then the screen', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide: true })
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
    await settle()
    await goBack()
    expect(readLevels().chat).toBe(false)
    expect(readScreen()).toBe('create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test('after a match closed them, Back leaves champ select at once', async () => {
    await openAt('/connected/lobby')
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
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide })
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
    await goForward()
    expect(readScreen()).toBe('champ-select')
    expect(readLevels().chat).toBe(false)
  })

  test('a chat keeps its place and its Back through the two layouts', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide: true })
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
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
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
    await openSocial()
    useUiStore.getState().setSocialOpen(false)
    flush()
    useUiStore.getState().setSocialOpen(true)
    flush()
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
    await openAt('/connected/lobby', { phase: 'Lobby', wide: true })
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
    await settle()
    useNavigationStore.getState().pushScreen({ screen: 'create-lobby' })
    flush()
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
    expect(readHistorySocialLevel()).toBe(0)

    const currentPath = readCurrentPath()

    await settle(100)
    expect(readCurrentPath()).toBe(currentPath)

    // Its own closed chat is ahead, with nothing after it
    await goForward()
    expect(readCurrentPath()).toBe(currentPath)
    expect(readHistorySocialLevel()).toBe(0)

    await goBack()
    expect(readScreen()).toBe('lobby')
  })
})

describe('the screen a lobby was created from, left behind champ select', () => {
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

    Reflect.set(document, 'startViewTransition', (callback: (() => Promise<void> | void) | { update: () => Promise<void> }) => {
      const transition = {}
      const update = typeof callback === 'function' ? callback : callback.update

      aborted += current === null ? 0 : 1
      current = transition

      const updateCallbackDone = new Promise((resolve) => {
        setTimeout(resolve, 0)
      }).then(() => {
        return update()
      })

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

  test('a pending create cannot replace a reopened draft', async () => {
    const request = transport.request.bind(transport)
    const pending = Promise.withResolvers<void>()

    transport.request = async (path, method, body) => {
      const result = await request(path, method, body)

      if (path === LcuPaths.lobby.lobby && method === LcuHttpMethod.POST) {
        await pending.promise
      }

      return result
    }

    await openConfirm()
    await press('Confirm')
    expect(writes).toEqual([CREATE])
    await goBack()
    expect(readScreen()).toBe('lobby')
    useNavigationStore.getState().pushScreen({ screen: 'create-lobby' })
    await settle(60)
    await press('Next')
    const draft = findAnswer('createLobby.next')

    expect(draft).toBeDefined()
    pending.resolve()
    await settle(60)
    expect(readCurrentPath()).toBe('/connected/create-lobby')
    expect(findAnswer('createLobby.next')).toBe(draft)
  })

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
        globalThis.history.back()
        await settle(pace === 'at once' ? 0 : 400)
      }

      await settle(400)
      expect(readScreen()).toBe('champ-select')
      expect(readCurrentPath()).toBe('/connected/champ-select')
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

      useNavigationStore.getState().pushScreen({ screen: 'create-lobby' })
      flush()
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
    await openAt('/connected/lobby', { phase: 'Lobby', wide: true })
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
    await settle(100)
    useNavigationStore.getState().pushScreen({ screen: 'create-lobby' })
    flush()
    await settle(300)
    await enterChampSelect()
    expect(readScreen()).toBe('champ-select')
    aborted = 0

    for (let back = 0; back < 2; back += 1) {
      globalThis.history.back()
      await settle(gap)
    }

    await settle(300)
    expect(readScreen()).toBe('lobby')
    expect(readHistorySocialLevel()).toBe(0)
    await goForward()
    expect(readScreen()).toBe('champ-select')
    expect(useUiStore.getState().openChat.open).toBe(false)
    expect(aborted).toBe(0)
  })

  test('a chat opened over it leaves it no way back either', async () => {
    await openConfirm(true)
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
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
    expect(readHistorySocialLevel()).toBe(0)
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
  test.each<{ answer: unknown; event: string | null; label: string; sent: string[] }>([
    { answer: 'ChampSelect', event: 'ReadyCheck', label: 'champ select, and an event of the check before it', sent: [] },
    { answer: {}, event: null, label: 'no phase', sent: [] },
    { answer: 'Lobby', event: 'Matchmaking', label: 'the lobby, and an event of the search', sent: [CREATE] },
  ])('a Confirm answered with $label', async ({ answer, event, sent }) => {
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
  test.each<{ disconnected: string; language: string; name: string; wide: boolean }>([
    {
      disconnected: 'Disconnected. Your friends will be back when the connection is.',
      language: 'en',
      name: 'beside the screens',
      wide: true,
    },
    {
      disconnected: 'Sin conexión. Tus amigos volverán cuando vuelva la conexión.',
      language: 'es',
      name: 'over the screens',
      wide: false,
    },
  ])('blocks everything until closed, then Social is disconnected ($name)', async ({ disconnected, language, wide }) => {
    await i18n.changeLanguage(language)
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide })
    useUiStore.getState().setSocialOpen(true)
    flush()
    await settle()
    expect(findSearch()?.closest('[inert]')).toBeNull()

    loseConnection()
    await settle()
    expect(findDialog()?.closest('[inert]')).toBeNull()
    expect(findDialog()?.closest('[data-overlays]')).toBeNull()
    expect(findSearch()?.closest('[inert]')).not.toBeNull()
    expect(document.querySelector('main')?.closest('[inert]')).not.toBeNull()
    // Nothing says there are no friends
    expect(document.body.textContent).not.toContain(i18n.t('social.empty'))

    await closeLostModal()
    expect(findDialog()).toBeNull()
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
    expect(findDialog()).not.toBeNull()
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
    expect(findDialog()?.closest('[inert]')).toBeNull()
    expect(findDialog()?.closest('[aria-hidden="true"]')).toBeNull()
    expect(findDialog()?.contains(document.activeElement)).toBe(true)

    await reconnect()
    await settle(300)
    expect(findDialog()).toBeNull()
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

    expect(findDialog()).toBeNull()
    expect(readField().closest('[inert]')).toBeNull()
  })
})

describe('a match found', () => {
  const MEMBER = 'lobby.memberMenu.promote'
  let restoreFocus: (() => void) | null = null

  beforeEach(() => {
    const originalFocus: unknown = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'focus')?.value

    // As browsers do, unlike jsdom
    const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function skipInert(this: HTMLElement, options) {
      if (!this.closest('[inert]') && typeof originalFocus === 'function') {
        Reflect.apply(originalFocus, this, [options])
      }
    })

    restoreFocus = () => {
      spy.mockRestore()
    }
  })

  afterEach(() => {
    restoreFocus?.()
    restoreFocus = null
  })

  function findMemberSheet(): HTMLElement | undefined {
    return [...document.querySelectorAll<HTMLElement>('[role="dialog"]:not([data-social])')].find(({ textContent }) => {
      return textContent.includes(i18n.t(MEMBER))
    })
  }

  async function openMemberSheet(): Promise<void> {
    const opener = document.querySelector<HTMLElement>(`button[aria-label="${i18n.t(MEMBER)}"]`)

    opener?.focus()
    opener?.click()
    flush()
    await settle(400)
  }

  async function closeMemberSheet(closing: 'click' | 'keyboard'): Promise<void> {
    if (closing === 'click') {
      findMemberSheet()
        ?.querySelector<HTMLElement>(`button[aria-label="${i18n.t('common.back')}"]`)
        ?.click()

      flush()
      await settle(400)
    } else {
      await pressEscape()
    }

    expect(findMemberSheet()).toBeUndefined()
  }

  async function expectOnlyMemberSheet(): Promise<void> {
    expect(document.querySelectorAll('[role$="dialog"]')).toHaveLength(1)
    expect(findMemberSheet()?.contains(document.activeElement)).toBe(true)
    expect(readHidden()).toBeNull()
    expect(useUiStore.getState().isSocialOpen).toBe(true)
  }

  test.each([
    ['from upright to sideways, with Social docked', false],
    ['from sideways, with Social docked, to upright', true],
  ])('is the same one over everything, told once, as the phone turns %s', async (_name, wide) => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()

    await openAt('/connected/lobby', { phase: 'Matchmaking', wide })
    await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await settle(400)

    const dialog = findDialog()
    const focused = document.activeElement

    expect(dialog?.closest('[data-overlays]')).toBeNull()
    expect(dialog?.contains(focused)).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)

    await resize(!wide)
    expect(findDialog()).toBe(dialog)
    expect(dialog?.closest('[data-overlays], [inert], [aria-hidden="true"]')).toBeNull()
    expect(document.activeElement).toBe(focused)
    expect(play).toHaveBeenCalledTimes(1)

    const answers = [...(dialog?.querySelectorAll('button') ?? [])].filter(({ textContent }) => {
      return textContent === i18n.t('readyCheck.accept') || textContent === i18n.t('readyCheck.decline')
    })

    expect(
      answers.map(({ disabled }) => {
        return disabled
      }),
    ).toEqual([false, false])
  })

  describe.each([
    ['Social', false],
    ['a chat', true],
  ])('with %s open', (_open, hasChat) => {
    test.each<{ key: string; name: string; path: string; wide: boolean }>([
      { key: 'readyCheck.accept', name: 'Accept', path: LcuPaths.matchmaking.readyCheckAccept, wide: false },
      { key: 'readyCheck.decline', name: 'Decline', path: LcuPaths.matchmaking.readyCheckDecline, wide: false },
      { key: 'readyCheck.accept', name: 'Accept, from sideways', path: LcuPaths.matchmaking.readyCheckAccept, wide: true },
      { key: 'readyCheck.decline', name: 'Decline, from sideways', path: LcuPaths.matchmaking.readyCheckDecline, wide: true },
    ])('keeps the focus as the phone turns and back, and then gives it back: $name', async ({ key, path, wide }) => {
      const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()

      play.mockClear()
      await openAt('/connected/lobby', { phase: 'Matchmaking', wide })

      if (hasChat) {
        await openChat(AHRI.id)
        await write('one sec')
      } else {
        useUiStore.getState().setSocialOpen(true)
        flush()
      }

      await settle(400)

      const sent = vi.spyOn(transport, 'request')

      await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
      await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
      await settle(400)

      const dialog = findDialog()
      const answer = [...(dialog?.querySelectorAll('button') ?? [])].find(({ textContent }) => {
        return textContent === i18n.t(key)
      })

      answer?.focus()
      flush()

      for (const isWideNow of [!wide, wide, !wide, wide]) {
        await resize(isWideNow)
        expect(findDialog()).toBe(dialog)
        expect(answer?.closest('[inert], [aria-hidden="true"]')).toBeNull()
        expect(document.activeElement).toBe(answer)
        // Nothing else takes a tap or the keyboard
        expect(document.querySelector('main')?.closest('[inert]')).not.toBeNull()
        expect(findSearch()?.closest('[inert]')).not.toBeNull()
      }

      expect(play).toHaveBeenCalledTimes(1)
      answer?.click()
      flush()
      await settle()

      expect(
        sent.mock.calls.flatMap(([to, method]) => {
          return method === 'POST' ? [to] : []
        }),
      ).toEqual([path])

      // Declined or not, the client closes it
      await emit(LcuPaths.gameflow.phase, 'Lobby')
      await settle(400)
      expect(findDialog()).toBeNull()
      expect(findSearch()).not.toBeNull()

      if (hasChat) {
        expect(readField().value).toBe('one sec')
        expect(readField().closest('[inert], [aria-hidden="true"]')).toBeNull()
      } else {
        expect(findSearch()?.closest('[inert], [aria-hidden="true"]')).toBeNull()
      }

      if (!wide) {
        // Over the screens, it holds the focus again
        const layer = (hasChat ? readField() : findSearch())?.closest('[role="dialog"]')

        expect(layer?.contains(document.activeElement)).toBe(true)
        expect(document.querySelector('main')?.closest('[aria-hidden="true"]')).not.toBeNull()
        await goBack()
        expect(useUiStore.getState().openChat.open).toBe(false)
        expect(useUiStore.getState().isSocialOpen).toBe(hasChat)
      } else {
        expect(document.querySelector('main')?.closest('[inert], [aria-hidden="true"]')).toBeNull()
      }
    })
  })

  test('closed without turning the phone, gives the focus back to the message being written', async () => {
    await openAt('/connected/lobby', { phase: 'Matchmaking' })
    await openChat(AHRI.id)
    await settle(400)
    readField().focus()
    flush()
    await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await settle(400)
    expect(findDialog()?.contains(document.activeElement)).toBe(true)
    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await settle(400)
    expect(document.activeElement).toBe(readField())
  })

  test('is shown to screen readers over a sheet of Social that opens anew as the phone turns', async () => {
    await openAt('/connected/lobby', { phase: 'Matchmaking' })
    useUiStore.getState().setSocialOpen(true)
    flush()
    await settle(400)
    document.querySelector<HTMLElement>(`button[aria-label="${i18n.t('social.options.title')}"]`)?.click()
    flush()
    await settle(400)
    await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await settle(400)

    for (const wide of [true, false]) {
      await resize(wide)
      expect(findDialog()?.closest('[inert], [aria-hidden="true"]')).toBeNull()
    }
  })

  describe.each(['match', 'loss'])('a sheet under a %s', (over) => {
    const OPTIONS = 'social.options.title'
    const FRIEND = 'social.addFriend.title'

    async function interrupt(turns: boolean[]): Promise<void> {
      if (over === 'match') {
        await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
        await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
      } else {
        loseConnection()
      }

      await settle(400)

      for (const isWideNow of turns) {
        await resize(isWideNow)
      }

      expect(findDialog()?.contains(document.activeElement)).toBe(true)

      if (over === 'match') {
        const decline = [...(findDialog()?.querySelectorAll('button') ?? [])].find(({ textContent }) => {
          return textContent === i18n.t('readyCheck.decline')
        })

        decline?.focus()
        decline?.click()
        flush()
        await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'Declined', state: 'InProgress', timer: 2 })
        await emit(LcuPaths.gameflow.phase, 'Lobby')
      } else {
        await reconnect()
      }

      await settle(400)
      expect(findDialog()).toBeNull()
    }

    test.each<{
      closing: 'click' | 'keyboard'
      key: string
      name: string
      rounds: boolean[][]
      startsWide: boolean
    }>([
      { closing: 'keyboard', key: OPTIONS, name: "Social's, without turning", rounds: [[]], startsWide: false },
      { closing: 'keyboard', key: OPTIONS, name: "Social's, turned and back", rounds: [[true, false]], startsWide: false },
      {
        closing: 'keyboard',
        key: OPTIONS,
        name: "Social's, turned and back, then again without turning",
        rounds: [[true, false], []],
        startsWide: false,
      },
      {
        closing: 'click',
        key: OPTIONS,
        name: "Social's, turned and back, closed with its button",
        rounds: [[true, false]],
        startsWide: false,
      },
      { closing: 'keyboard', key: OPTIONS, name: "Social's, turned upright", rounds: [[false]], startsWide: true },
      { closing: 'keyboard', key: OPTIONS, name: "Social's, turned sideways", rounds: [[true]], startsWide: false },
      {
        closing: 'keyboard',
        key: FRIEND,
        name: "Social's, turned and back, with a field",
        rounds: [[true, false]],
        startsWide: false,
      },
      { closing: 'keyboard', key: MEMBER, name: "the lobby's, without turning", rounds: [[]], startsWide: false },
      { closing: 'keyboard', key: MEMBER, name: "the lobby's beside Social, without turning", rounds: [[]], startsWide: true },
      { closing: 'keyboard', key: MEMBER, name: "the lobby's, turned sideways", rounds: [[true]], startsWide: false },
      {
        closing: 'click',
        key: MEMBER,
        name: "the lobby's, turned sideways, closed with its button",
        rounds: [[true]],
        startsWide: false,
      },
      { closing: 'keyboard', key: MEMBER, name: "the lobby's, turned upright", rounds: [[false]], startsWide: true },
      { closing: 'click', key: MEMBER, name: "the lobby's, turned and back", rounds: [[true, false]], startsWide: false },
      {
        closing: 'keyboard',
        key: MEMBER,
        name: "the lobby's beside Social, turned and back",
        rounds: [[false, true]],
        startsWide: true,
      },
      {
        closing: 'keyboard',
        key: MEMBER,
        name: "the lobby's, turned sideways, then again without turning",
        rounds: [[true], []],
        startsWide: false,
      },
    ])('takes the focus back, and then gives it to its button: $name', async ({ closing, key, rounds, startsWide }) => {
      function findSheet(): HTMLElement | undefined {
        return [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((dialog) => {
          return (
            [...dialog.querySelectorAll('h2, button')].some(({ textContent }) => {
              return textContent === i18n.t(key)
            }) && !dialog.querySelector(`button[aria-label="${i18n.t(key)}"]`)
          )
        })
      }

      function findOpener(): HTMLElement | null {
        return document.querySelector(`button[aria-label="${i18n.t(key)}"]`)
      }

      await openAt('/connected/lobby', { party: true, phase: 'Matchmaking', wide: startsWide })

      if (key !== MEMBER) {
        useUiStore.getState().setSocialOpen(true)
        flush()
        await settle(400)
      }

      findOpener()?.focus()
      findOpener()?.click()
      flush()
      await settle(400)

      for (const turns of rounds) {
        await interrupt(turns)
        expect(findSheet()?.contains(document.activeElement)).toBe(true)
        expect(readHidden()).toBeNull()
      }

      if (closing === 'click') {
        findSheet()
          ?.querySelector<HTMLElement>(`button[aria-label="${i18n.t('common.back')}"]`)
          ?.click()

        flush()
        await settle(400)
      } else {
        await pressEscape()
      }

      expect(findSheet()).toBeUndefined()
      expect(useUiStore.getState().isSocialOpen).toBe(key !== MEMBER)
      expect(document.activeElement).toBe(findOpener())
      expect(readHidden()).toBeNull()
    })

    test.each<[string, boolean, 'click' | 'keyboard']>([
      ['Social', false, 'keyboard'],
      ['Social', false, 'click'],
      ['a chat', true, 'keyboard'],
    ])("the lobby's takes it as the phone turns upright, and %s opens once it closes", async (_name, hasChat, closing) => {
      await openAt('/connected/lobby', { party: true, phase: 'Matchmaking' })
      findSocialButton()?.focus()
      findSocialButton()?.click()
      flush()
      await settle(400)

      if (hasChat) {
        await openChat(AHRI.id)
        await write('one sec')
      }

      await resize(true)
      await openMemberSheet()
      await interrupt([false])
      await expectOnlyMemberSheet()
      await closeMemberSheet(closing)
      await expectSocial(hasChat)
      await pressEscape()

      if (hasChat) {
        await expectSocial(false)
        await pressEscape()
      }

      expect(useUiStore.getState().isSocialOpen).toBe(false)
      expect(document.activeElement?.closest('main')).not.toBeNull()
      expect(readHidden()).toBeNull()
    })

    test('a chat turned and back gives it to Social', async () => {
      await openAt('/connected/lobby', { phase: 'Matchmaking' })
      await openChat(AHRI.id)
      await settle(400)
      await interrupt([true, false])
      expect(readField().closest('[role="dialog"]')?.contains(document.activeElement)).toBe(true)
      await pressEscape()
      expect(useUiStore.getState()).toMatchObject({ isSocialOpen: true, openChat: { open: false } })
      expect(findSearch()?.closest('[role="dialog"]')?.contains(document.activeElement)).toBe(true)
      expect(readHidden()).toBeNull()
    })
  })

  // From Social's own button, without a notice
  test.each<[string, boolean, 'click' | 'keyboard']>([
    ['Social', false, 'keyboard'],
    ['Social', false, 'click'],
    ['a chat', true, 'keyboard'],
    ['a chat', true, 'click'],
  ])("the lobby's sheet stays alone as the window narrows, and %s opens once it closes", async (_name, hasChat, closing) => {
    await openAt('/connected/lobby', { party: true, phase: 'Lobby' })
    findSocialButton()?.focus()
    findSocialButton()?.click()
    flush()
    await settle(400)

    if (hasChat) {
      await openChat(AHRI.id)
      await write('one sec')
    }

    await resize(true)
    await openMemberSheet()

    for (const wide of [false, true, false]) {
      await resize(wide)
    }

    await expectOnlyMemberSheet()
    expect(readHistorySocialLevel()).toBe(0)
    await closeMemberSheet(closing)
    await expectSocial(hasChat)
    await goBack()
    expect(useUiStore.getState()).toMatchObject({ isSocialOpen: hasChat, openChat: { open: false } })
    expect(readCurrentPath()).toBe('/connected/lobby')
  })

  const ACCEPT: [string, string] = ['readyCheck.accept', LcuPaths.matchmaking.readyCheckAccept]
  const DECLINE: [string, string] = ['readyCheck.decline', LcuPaths.matchmaking.readyCheckDecline]

  async function openMatch({
    key,
    open,
    timer = 3,
    wide,
  }: {
    key: string
    open: string
    timer?: number
    wide: boolean
  }): Promise<{ readPosts: () => string[] }> {
    await openAt('/connected/lobby', { party: true, phase: 'Matchmaking', wide })

    if (open === 'a chat') {
      await openChat(AHRI.id)
      await write('one sec')
    } else if (open === "the lobby's sheet") {
      await openMemberSheet()
    } else if (open !== 'nothing') {
      useUiStore.getState().setSocialOpen(true)
      flush()
      await settle(400)
    }

    if (open === "Social's sheet") {
      document.querySelector<HTMLElement>(`button[aria-label="${i18n.t('social.options.title')}"]`)?.click()
      flush()
    }

    await settle(400)
    await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(timer))
    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await settle(400)
    findAnswer(key)?.focus()
    flush()

    const sent = vi.spyOn(transport, 'request')

    return {
      readPosts: () => {
        return sent.mock.calls.flatMap(([to, method]) => {
          return method === 'POST' ? [to] : []
        })
      },
    }
  }

  describe.each([
    ['as the app opens', false],
    ['after a drop', true],
  ])('read %s', (_when, drops) => {
    test.each<[string, number, [string, string]]>([
      ['before an event', 100, ACCEPT],
      ['before an event', 100, DECLINE],
      ['after a newer event', 900, ACCEPT],
      ['after a newer event', 900, DECLINE],
    ])('%s (%i ms), keeps the button chosen and answers once: %s', async (_order, delay, [key, path]) => {
      if (drops) {
        await openMatch({ key, open: 'nothing', wide: false })
        loseConnection()
        await settle(100)
        delays.set(LcuPaths.matchmaking.readyCheck, delay)
        await reconnect()
        await settle(200)
      } else {
        transport.mockReadyCheck(createReadyCheck(3))
        delays.set(LcuPaths.matchmaking.readyCheck, delay)
        await openAt('/connected/lobby')
        await settle(200)
      }

      // The read already took 3
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(5.1))
      await settle(200)

      const answer = findAnswer(key)

      answer?.focus()
      flush()
      await settle(700)
      expect(queryClient.getQueryData(readyCheckDescriptor.queryKey)).toMatchObject({ timer: 5.1 })
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(5.9))
      expect(findAnswer(key)).toBe(answer)
      expect(document.activeElement).toBe(answer)

      const sent = vi.spyOn(transport, 'request').mockClear()

      answer?.click()
      await flushMicrotasks()

      // Without reading it first
      expect(
        sent.mock.calls.find(([to]) => {
          return to.startsWith(LcuPaths.matchmaking.readyCheck)
        }),
      ).toEqual([path, 'POST', undefined])

      await settle(100)

      expect(
        sent.mock.calls.filter(([, method]) => {
          return method === 'POST'
        }),
      ).toHaveLength(1)
    })
  })

  test.each([ACCEPT, DECLINE])('turned without a drop, the phone keeps the button chosen: %s', async (key, path) => {
    const { readPosts } = await openMatch({ key, open: 'Social', wide: false })
    const answer = findAnswer(key)

    for (const wide of [true, false]) {
      await resize(wide)
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(wide ? 4 : 5))
      expect(document.activeElement).toBe(answer)
    }

    await pressEnter()
    expect(readPosts()).toEqual([path])
  })

  test('answered with the phone offline, it is not sent once it is back', async () => {
    const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })

    onlineManager.setOnline(false)
    flush()
    transport.request = rejectDisconnectedRequest

    await choose(ACCEPT[0])

    const before = vi.fn(rejectDisconnectedRequest)

    transport.request = before
    onlineManager.setOnline(true)
    flush()
    await settle(200)

    expect(
      before.mock.calls.filter(([, method]) => {
        return method === 'POST'
      }),
    ).toEqual([])

    expect(readPosts()).toEqual([])
  })

  describe('and the connection drops', () => {
    test.each<{ answer: [string, string]; open: string; turns: boolean[]; wide: boolean }>([
      { answer: ACCEPT, open: 'nothing', turns: [], wide: false },
      { answer: ACCEPT, open: 'Social', turns: [], wide: false },
      { answer: DECLINE, open: 'Social', turns: [], wide: true },
      { answer: DECLINE, open: 'Social', turns: [true], wide: false },
      { answer: ACCEPT, open: 'Social', turns: [false], wide: true },
      { answer: DECLINE, open: 'a chat', turns: [], wide: false },
      { answer: ACCEPT, open: 'a chat', turns: [], wide: true },
      { answer: ACCEPT, open: 'a chat', turns: [true, false], wide: false },
      { answer: DECLINE, open: 'a chat', turns: [false], wide: true },
      { answer: ACCEPT, open: "Social's sheet", turns: [], wide: false },
      { answer: DECLINE, open: "Social's sheet", turns: [], wide: true },
      { answer: ACCEPT, open: "Social's sheet", turns: [true], wide: false },
      { answer: DECLINE, open: "Social's sheet", turns: [false], wide: true },
      { answer: DECLINE, open: "the lobby's sheet", turns: [], wide: false },
      { answer: ACCEPT, open: "the lobby's sheet", turns: [], wide: true },
      { answer: ACCEPT, open: "the lobby's sheet", turns: [true], wide: false },
      { answer: DECLINE, open: "the lobby's sheet", turns: [false], wide: true },
    ])(
      'it asks for the answer anew once it is back, over $open (wide: $wide, turns: $turns)',
      async ({ answer: [key, path], open, turns, wide }) => {
        const { readPosts } = await openMatch({ key, open, wide })
        const answer = findAnswer(key)

        loseConnection()
        await settle(400)

        for (const isWideNow of turns) {
          await resize(isWideNow)
        }

        expect(answer?.closest('[inert]')).not.toBeNull()
        await reconnect()
        await settle(400)
        // The match may be another: the keyboard stays in the notice, on neither answer
        expect(document.activeElement).toBe(findDialog())
        expect(readHidden()).toBeNull()
        await pressEnter()
        expect(readPosts()).toEqual([])
        expect(findAnswer(key)).toBe(answer)
        expect(isReady(key)).toBe(true)
        await choose(key)
        expect(readPosts()).toEqual([path])

        // It gives the focus back to what's under it
        await emit(LcuPaths.gameflow.phase, 'Lobby')
        await settle(400)

        if (open !== 'nothing' && !(turns.at(-1) ?? wide)) {
          expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull()
        }

        expect(readHidden()).toBeNull()
        expect(readPosts()).toEqual([path])
      },
    )

    test.each<[string, unknown]>([
      ['is out of time', { playerResponse: 'None', state: 'InProgress', timer: 11 }],
      ['was accepted on the PC', { playerResponse: 'Accepted', state: 'InProgress', timer: 4 }],
      ['is another one', { playerResponse: 'None', state: 'InProgress', timer: 1 }],
    ])('Enter answers nothing once the match %s', async (_name, readyCheck) => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'Social', wide: false })
      const dialog = findDialog()

      loseConnection()
      await settle(400)
      transport.setState(LcuPaths.matchmaking.readyCheck, readyCheck)
      await reconnect()
      await settle(400)
      expect(findDialog()).toBe(dialog)
      // Nothing behind it either
      expect(document.activeElement?.closest('button')).toBeNull()
      expect(readHidden()).toBeNull()
      await pressEnter()
      expect(readPosts()).toEqual([])
    })

    test('accepted on the PC meanwhile, it can still be declined', async () => {
      const { readPosts } = await openMatch({ key: DECLINE[0], open: 'nothing', wide: false })

      loseConnection()
      transport.setState(LcuPaths.matchmaking.readyCheck, createReadyCheck(4, { playerResponse: 'Accepted' }))
      await reconnect()
      await settle(400)
      await pressEnter()
      expect(readPosts()).toEqual([])
      await choose(DECLINE[0])
      expect(readPosts()).toEqual([DECLINE[1]])
    })

    test.each<[string, [string, string], 'click' | 'keyboard' | 'space' | 'touch']>([
      ['read', ACCEPT, 'click'],
      ['read', DECLINE, 'keyboard'],
      ['told', ACCEPT, 'keyboard'],
      ['told', DECLINE, 'click'],
      ['read', DECLINE, 'touch'],
      ['told', ACCEPT, 'touch'],
      ['told', DECLINE, 'space'],
    ])('until it is %s again, no answer leaves, then or later: %s, %s', async (how, [key, path], gesture) => {
      const { readPosts } = await openMatch({ key, open: 'nothing', wide: false })
      const answer = findAnswer(key)

      loseConnection()
      await settle(400)
      delays.set(LcuPaths.matchmaking.readyCheck, how === 'read' ? 600 : 5000)
      // Another match, that a drop hides
      transport.setState(LcuPaths.matchmaking.readyCheck, createReadyCheck(1))
      await reconnect()
      await settle(200)

      answer?.focus()
      flush()

      if (gesture === 'touch') {
        answer?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
        flush()
      } else if (gesture === 'space') {
        answer?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ' ' }))
        flush()
      } else {
        answer?.click()
        await flushMicrotasks()
      }

      expect(readPosts()).toEqual([])
      expect(findDialog()?.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe('Updating...')
      expect([isReady(ACCEPT[0]), isReady(DECLINE[0])]).toEqual([false, false])
      // Within reach of the keyboard
      expect(answer?.disabled).toBe(false)

      await (how === 'told' ? emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(1)) : settle(500))

      expect(findDialog()?.querySelector('[role="progressbar"]')).toBeNull()
      expect(isReady(key)).toBe(true)
      expect(document.activeElement).toBe(findDialog())

      // Let go now
      if (gesture === 'touch') {
        answer?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
        await flushMicrotasks()
      } else {
        await pressEnter()
      }

      await settle(200)
      expect(readPosts()).toEqual([])

      if (gesture === 'click') {
        answer?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
        answer?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
        await flushMicrotasks()
      } else {
        await choose(key)
      }

      await settle(100)
      expect(readPosts()).toEqual([path])
    })

    test("what says it's updating takes no room, with the mode's icon or while the maps are still being read", async () => {
      const icon = '/lol-game-data/assets/icon.png'

      transport.setState(LcuPaths.lobby.lobby, { gameConfig: { queueId: 450 }, localMember: {}, members: [] })

      transport.setState(LcuPaths.gameQueues.queues, [
        { category: 'PvP', description: 'ARAM', gameMode: 'ARAM', id: 450, mapId: 12, queueAvailability: 'Available' },
      ])

      transport.setState(LcuPaths.maps.maps, [{ assets: { 'game-select-icon-active': icon }, gameMode: 'ARAM', id: 12 }])
      delays.set(LcuPaths.maps.maps, 60_000)
      await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })

      for (const hasIcon of [false, true]) {
        const atRest = readRing()

        expect(atRest).toHaveLength(hasIcon ? 2 : 1)
        expect(Boolean(findDialog()?.querySelector('img'))).toBe(hasIcon)
        loseConnection()
        delays.set(LcuPaths.matchmaking.readyCheck, 5000)
        await reconnect()

        // Beside the text, with nothing else in the ring's column
        const loader = findDialog()?.querySelector('[role="progressbar"]')

        expect(readRing()).toEqual(atRest)
        expect(loader?.parentElement).toBe(atRest[0])

        delays.set(LcuPaths.maps.maps, 0)
        await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(4))
        expect(findDialog()?.querySelector('[role="progressbar"]')).toBeNull()
        expect(readRing()).toEqual(atRest)

        if (!hasIcon) {
          // The next connection reads them
          loseConnection()
          // As the transport does with what was on its way
          transport.cancelPending()
          await settle(60)
          await reconnect()
          await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(5))
        }
      }
    })

    test.each<{ answer: [string, string]; closing: string; phaseDelay: number; readDelay: number }>([
      { answer: ACCEPT, closing: 'Enter', phaseDelay: 0, readDelay: 0 },
      { answer: DECLINE, closing: 'a tap', phaseDelay: 0, readDelay: 0 },
      { answer: DECLINE, closing: 'Enter', phaseDelay: 0, readDelay: 1500 },
      { answer: ACCEPT, closing: 'a tap', phaseDelay: 700, readDelay: 0 },
    ])(
      'the notice closed with $closing, the match comes back on neither answer (read in $readDelay ms, its phase in $phaseDelay): $answer',
      async ({ answer: [key, path], closing, phaseDelay, readDelay }) => {
        const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })

        loseConnection()
        await settle(400)

        if (closing === 'Enter') {
          expect(document.activeElement?.textContent).toBe(i18n.t('common.close'))
          await pressEnter()
        } else {
          await closeLostModal()
        }

        // It goes with everything else the client had said
        expect(findDialog()).toBeFalsy()
        delays.set(LcuPaths.matchmaking.readyCheck, readDelay)
        delays.set(LcuPaths.gameflow.phase, phaseDelay)
        transport.setState(LcuPaths.matchmaking.readyCheck, createReadyCheck(1))
        await reconnect()
        await settle(Math.max(readDelay, phaseDelay) + 400)
        expect(findDialog()).toBeTruthy()
        await pressEnter()
        expect(readPosts()).toEqual([])
        expect(document.activeElement).toBe(findDialog())
        await choose(key)
        expect(readPosts()).toEqual([path])
      },
    )

    test('the notice closed and that match gone, or without one, the next opens on Accept', async () => {
      await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })
      loseConnection()
      await settle(400)
      await closeLostModal()
      transport.mockReadyCheck(null)
      transport.mockGameflowPhase('Matchmaking')
      await reconnect()
      await settle(400)

      for (const loses of [false, true]) {
        if (loses) {
          await emit(LcuPaths.matchmaking.readyCheck, null, 404)
          await emit(LcuPaths.gameflow.phase, 'Matchmaking')
          await settle(400)
          loseConnection()
          await settle(400)
          await closeLostModal()
          await reconnect()
          await settle(400)
        }

        expect(findDialog()).toBeFalsy()
        await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(1))
        await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
        await settle(400)
        expect(document.activeElement).toBe(findAnswer(ACCEPT[0]))
      }
    })

    test('part of it, or what it was before, confirms nothing', async () => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })

      loseConnection()
      // The old connection's last words
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(3))
      delays.set(LcuPaths.matchmaking.readyCheck, 5000)
      await reconnect()

      for (const readyCheck of [
        { timer: 4 },
        { state: 'InProgress', timer: 4 },
        createReadyCheck(4, { state: 'StrangerNotReady' }),
      ]) {
        await emit(LcuPaths.matchmaking.readyCheck, readyCheck)
        expect(isReady(ACCEPT[0])).toBe(false)
        await choose(ACCEPT[0])
      }

      expect(readPosts()).toEqual([])
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(5))
      expect(isReady(ACCEPT[0])).toBe(true)

      // Lost again, it's old again
      loseConnection()
      await reconnect()
      await settle(100)
      expect(isReady(ACCEPT[0])).toBe(false)
      await choose(ACCEPT[0])
      expect(readPosts()).toEqual([])
    })

    test('a read that fails waits for the next event, and a match nobody tells of goes away', { timeout: 10_000 }, async () => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', timer: 10, wide: false })
      const baseRequest = transport.request.bind(transport)

      transport.request = (path, method, body) => {
        return path === LcuPaths.matchmaking.readyCheck ? Promise.reject(new Error('timeout')) : baseRequest(path, method, body)
      }

      loseConnection()
      await settle(1200)
      await reconnect()
      await settle(1000)
      expect(findDialog()).not.toBeNull()
      await settle(2500)
      expect(findDialog()).toBeNull()
      expect(document.querySelector('main')?.closest('[inert]')).toBeNull()

      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(1))
      await settle(400)
      expect(findDialog()).not.toBeNull()
      await choose(ACCEPT[0])
      expect(readPosts()).toEqual([ACCEPT[1]])
    })

    test('another match at the same second starts its own countdown', async () => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', timer: 9, wide: false })

      loseConnection()
      await settle(2200)
      expect(findAnswer(ACCEPT[0])?.disabled).toBe(true)
      await reconnect()
      await settle(200)
      expect(isReady(ACCEPT[0])).toBe(true)
      await choose(ACCEPT[0])
      expect(readPosts()).toEqual([ACCEPT[1]])
    })

    test('and time runs out meanwhile, the focus goes to the match, not to its button', async () => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'Social', timer: 10, wide: false })

      loseConnection()
      await settle(1200)
      expect(findAnswer(ACCEPT[0])?.disabled).toBe(true)
      transport.setState(LcuPaths.matchmaking.readyCheck, createReadyCheck(11))
      await reconnect()
      await settle(400)
      expect(document.activeElement).toBe(findDialog())
      await pressEnter()
      expect(readPosts()).toEqual([])
    })

    test('and the notice is closed with a chat open, the focus goes to Social', async () => {
      await openAt('/connected/lobby', { party: true, phase: 'Lobby' })
      findSocialButton()?.focus()
      findSocialButton()?.click()
      flush()
      await settle(400)

      const row = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(({ textContent }) => {
        return textContent.includes(AHRI.gameName)
      })

      // With the keyboard
      row?.focus()
      row?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
      row?.click()
      flush()
      await settle(400)
      readField().focus()
      flush()
      loseConnection()
      await settle(400)
      await closeLostModal()
      expect(useUiStore.getState()).toMatchObject({ isSocialOpen: true, openChat: { open: false } })
      expect(findSearch()?.closest('[role="dialog"]')?.contains(document.activeElement)).toBe(true)
      expect(readHidden()).toBeNull()
    })
  })

  test.each([false, true])('is blocked by a lost connection, and back once it is over (wide: %s)', async (wide) => {
    await openAt('/connected/lobby', { phase: 'Matchmaking', wide })
    await openChat(AHRI.id)
    await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await settle(400)

    const dialog = findDialog()

    loseConnection()
    await settle(400)
    await resize(!wide)

    const notice = [...document.querySelectorAll('[role="alertdialog"]')].find((each) => {
      return each !== dialog
    })

    expect(notice?.closest('[inert], [aria-hidden="true"]')).toBeNull()
    expect(notice?.contains(document.activeElement)).toBe(true)
    expect(dialog?.closest('[inert]')).not.toBeNull()

    await reconnect()
    await settle(400)
    expect(findDialog()).toBe(dialog)
    expect(dialog?.closest('[inert], [aria-hidden="true"]')).toBeNull()
    expect(findSearch()?.closest('[inert]')).not.toBeNull()
  })
})

describe('turn notifications', () => {
  const shown: string[] = []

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

    useNavigationStore.getState().pushScreen({ screen: 'lobby' })
    flush()
    await settle(60)
    await emit(LcuPaths.champSelect.session, createTurn('pick', 25, { id: 2 }))
    expect(readScreen()).toBe('lobby')
    expect(shown).toEqual(['your-turn-ban', 'your-turn-pick'])

    useNavigationStore.getState().pushScreen({ screen: 'champ-select' })
    flush()
    await settle(60)
    expect(readScreen()).toBe('champ-select')
    expect(shown).toEqual(['your-turn-ban', 'your-turn-pick'])
  })

  test('the low timer comes once, though the clock wavers around ten', async () => {
    for (const seconds of [9, 10, 9, 10, 8]) {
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
    useRelayStore.getState().setConnected()
    flush()
    await settle(40)
    expect(shown).toEqual(['your-turn-pick'])
    await settle(100)
    expect(shown).toEqual(['your-turn-pick', 'low-timer'])
  })
})
