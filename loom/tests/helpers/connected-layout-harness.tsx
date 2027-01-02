import { Match, render, Switch } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'

import { LcuHttpMethod, type LcuHttpMethodValue, LcuPaths, type LcuResult } from '@shoma/protocol-contract'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, expect, vi } from 'vitest'

import { ChatButton } from '@/components/layout/chat-button'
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

export const AHRI = { availability: 'chat', gameName: 'Ahri', gameTag: 'LAN', id: 'ahri@pvp', puuid: 'ahri', summonerId: 1 }
export const BRAUM = { availability: 'chat', gameName: 'Braum', gameTag: 'LAN', id: 'braum@pvp', puuid: 'braum', summonerId: 2 }

export const SESSION = {
  actions: [],
  myTeam: [],
  theirTeam: [],
  timer: { adjustedTimeLeftInPhase: 30_000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
}

export interface PendingMessageSend {
  body: unknown
  path: string
  settle: (status: number) => void
}

let dispose: (() => void) | null = null
let queryClient: QueryClient
let transport: MockLcuTransport
// How long the client takes to answer a path
let delays = new Map<string, number>()
// What's written to the lobby
let writes: string[] = []
// Answers of the messages on their way, oldest first
let sends: PendingMessageSend[] = []
let isWide = false
const widthListeners = new Set<() => void>()

export const connectedHarness = {
  clearWrites(): void {
    writes = []
  },
  get delays(): Map<string, number> {
    return delays
  },
  get queryClient(): QueryClient {
    return queryClient
  },
  get sends(): PendingMessageSend[] {
    return sends
  },
  get transport(): MockLcuTransport {
    return transport
  },
  get writes(): string[] {
    return writes
  },
}

export async function settle(ms = 20): Promise<void> {
  flush()
  await vi.advanceTimersByTimeAsync(Math.max(1, ms))
  flush()
}

export async function flushMicrotasks(): Promise<void> {
  flush()
  await Promise.resolve()
  flush()
}

export async function emit(path: string, content: unknown, status?: number): Promise<void> {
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

export function readCurrentPath(): string {
  return screenToPath(useNavigationStore.getState().screen)
}

export function readHistorySocialLevel(): number {
  const { state } = globalThis.history

  if (state && typeof state === 'object') {
    const level = Reflect.get(state, 'socialLevel')

    if (typeof level === 'number') {
      return level
    }
  }

  return 0
}

export function findSearch(): HTMLInputElement | null {
  return document.querySelector(`input[aria-label="${i18n.t('social.search')}"]`)
}

export function findDialog(): HTMLElement | null {
  return document.querySelector('[role="alertdialog"]')
}

export function readHidden(): Element | null | undefined {
  return document.activeElement?.closest('[inert], [aria-hidden="true"], [data-closed]')
}

export function findSocialButton(): HTMLElement | null {
  return document.querySelector('main button[aria-haspopup="dialog"]')
}

export function findAnswer(key: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find(({ textContent }) => {
    return textContent === i18n.t(key)
  })
}

export function createReadyCheck(timer: number, { playerResponse = 'None', state = 'InProgress' } = {}) {
  return { playerResponse, state, timer }
}

export function readRing(): Element[] {
  const ring = findDialog()?.querySelector('svg')?.parentElement

  return [...(ring?.children ?? [])].slice(1)
}

export function createTurn(type: 'ban' | 'pick', seconds: number, { id = 1, isInProgress = true } = {}) {
  return {
    ...SESSION,
    actions: [[{ actorCellId: 0, championId: 0, completed: false, id, isInProgress, type }]],
    localPlayerCellId: 0,
    myTeam: [{ cellId: 0, championId: 0 }],
    timer: { adjustedTimeLeftInPhase: seconds * 1000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
  }
}

export async function openSocial(): Promise<void> {
  useUiStore.getState().setSocialOpen(true)
  flush()
  await settle()
}

export function readLevels(): { chat: boolean; social: boolean } {
  const { isSocialOpen, openChat: chat } = useUiStore.getState()

  return { chat: chat.open, social: isSocialOpen }
}

export async function press(name: string): Promise<void> {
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

export async function enterChampSelect(session: object = SESSION): Promise<void> {
  await emit(LcuPaths.champSelect.session, session)
  await emit(LcuPaths.gameflow.phase, 'ChampSelect')
  await settle(400)
}

// Category, mode and queue, up to its Confirm
export async function openConfirm(wide = false): Promise<void> {
  await openAt('/connected/create-lobby', { creates: true, phase: 'Lobby', wide })
  await press('Next')
  await press('Next')
}

// Shown, with the focus and nothing over it
export async function expectSocial(hasChat: boolean): Promise<void> {
  expect(useUiStore.getState()).toMatchObject({ isSocialOpen: true, openChat: { open: hasChat } })
  expect((hasChat ? readField() : findSearch())?.closest('[role="dialog"]')?.contains(document.activeElement)).toBe(true)
  expect(readHidden()).toBeNull()
  expect(readHistorySocialLevel()).toBe(hasChat ? 2 : 1)

  if (hasChat) {
    expect(readField().value).toBe('one sec')
  }
}

export function isReady(key: string): boolean {
  const answer = findAnswer(key)

  return answer?.disabled === false && answer.getAttribute('aria-disabled') !== 'true'
}

// With the keyboard, from wherever it was
export async function choose(key: string): Promise<void> {
  findAnswer(key)?.focus()
  flush()
  await pressEnter()
}

export function rejectDisconnectedRequest(_path: string, _method?: LcuHttpMethodValue, _body?: unknown): Promise<LcuResult> {
  return Promise.reject(new Error('disconnected'))
}

export async function pressEscape(): Promise<void> {
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }))
  flush()
  await settle(400)
}

// As the browser does with the button that has the focus
export async function pressEnter(): Promise<void> {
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

export async function resize(wide: boolean): Promise<void> {
  isWide = wide

  widthListeners.forEach((listener) => {
    listener()
  })

  flush()
  await settle(400)
}

export async function openAt(
  url: string,
  { creates = false, party = false, phase = 'ReadyCheck', wide = false } = {},
): Promise<void> {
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

export function readScreen(): string | null | undefined {
  return document.querySelector('main')?.textContent
}

export function readField(): HTMLInputElement {
  const field = document.querySelector<HTMLInputElement>('input[aria-label="Message"]')

  if (!field) {
    throw new Error('No chat open')
  }

  return field
}

export async function write(value: string): Promise<void> {
  const field = readField()

  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await flushMicrotasks()
}

export async function openChat(id: string): Promise<void> {
  useUiStore.getState().setSocialOpen(true)
  useUiStore.getState().setOpenChat({ id, kind: 'friend', open: true })
  flush()
  await settle()
}

// The League client comes back with this account while Conduit keeps the session
export async function signInto(puuid: string): Promise<void> {
  useRelayStore.getState().lose('client-closed')
  flush()
  transport.setState(LcuPaths.summoner.currentSummoner, { gameName: puuid, puuid, summonerId: 9 })
  useRelayStore.getState().setConnected()
  flush()
  await settle()
}

export function loseConnection(): void {
  useRelayStore.getState().lose('pc')
  flush()
}

export async function reconnect(): Promise<void> {
  useRelayStore.getState().setConnected()
  flush()
  await settle(60)
}

export async function closeLostModal(): Promise<void> {
  const close = [...document.querySelectorAll('button')].find((button) => {
    return button.textContent === i18n.t('common.close')
  })

  close?.click()
  flush()
  await settle(400)
}

export async function goBack(): Promise<void> {
  globalThis.history.back()
  await settle(400)
}

export async function goForward(): Promise<void> {
  globalThis.history.forward()
  await settle(400)
}

export async function submit(): Promise<void> {
  readField().form?.requestSubmit()
  await flushMicrotasks()
}

export async function answerSend(index: number, status = 200): Promise<void> {
  sends[index]?.settle(status)
  flush()
  await settle()
}

export function installConnectedLayoutHooks(): void {
  beforeEach(async () => {
    vi.useFakeTimers()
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
    vi.useRealTimers()
  })
}
