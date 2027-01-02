import { type JSX, render as mountSolid, Show } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'

import { LcuPaths, type LcuResult, MobileOpcode } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { type DefaultOptions, QueryClient, QueryClientProvider, useQuery } from '@tanstack/solid-query'
import { afterEach, beforeEach, expect, vi } from 'vitest'

import { createLcuQueryOptions, lobbySessionDescriptor, perksCurrentPageDescriptor } from '@/core/lcu/queries'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { type AppScreen, resetNavigationForTest, screenToPath, type SlotKey, useNavigationStore } from '@/core/navigation'
import { LcuTransport } from '@/core/relay/lcu-transport'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useAccountStore } from '@/core/state/account-store'
import { createInitialRelayStoreState, useRelayStore } from '@/core/state/relay-store'
import { initialUiStoreState, useUiStore } from '@/core/state/ui-store'
import { useChampSelect } from '@/features/champ-select'
import { useChampSelectFiltersStore } from '@/features/champ-select/champ-select-filters-store'
import { RuneRecommender } from '@/features/champ-select/components/rune-recommender'
import { useChampSelectContext } from '@/features/champ-select/hooks/use-champ-select-context'
import { useCompanionEditor } from '@/features/champ-select/hooks/use-companion-editor'
import { useEmoteEditor } from '@/features/champ-select/hooks/use-emote-editor'
import { useStickyLobbyStore } from '@/features/lobby/lobby-store'
import { i18n } from '@/i18n'
import { isRecord } from '@/lib/type-guards'
import { PicksPanel } from '@/screens/champ-select/components/picks-panel'
import { RunesPanel } from '@/screens/champ-select/components/runes-panel'
import { LobbyScreen } from '@/screens/lobby/lobby-screen'
import { QuickPlayScreen } from '@/screens/quick-play/quick-play-screen'
import { SelectPositionScreen } from '@/screens/select-position/select-position-screen'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

import { MockRelayClient } from './mock-relay-client'

import type { QuickPlayPart } from '@/features/lobby/utils/quick-play-slots'

export const ME = {
  allowedInviteOthers: true,
  firstPositionPreference: 'UNSELECTED',
  gameName: 'Me',
  isLeader: true,
  secondPositionPreference: 'UNSELECTED',
  summonerId: 9,
}

export const FRIEND = { ...ME, gameName: 'Ahri', isLeader: false, summonerId: 1 }
export const SEARCH = LcuPaths.lobby.matchmakingSearch
export const READY = LcuPaths.lobby.quickplayMemberData
export const RUNES = '/lol-perks/v1/recommended-pages/champion/103/position/NONE/map/12'
export const BOT_PATH = '/lol-lobby/v1/lobby/custom/bots/Bot_1/uuid-1/200'

// The paths of the rune editor
export const STYLES = [
  [8000, 8400],
  [8400, 8000],
].map(([id = 0, sub = 0]) => {
  const rows = id === 8000 ? [[8010, 8005], [9111], [9104], [8014]] : [[8437], [8446], [8451], [8242]]

  return {
    allowedSubStyles: [sub],
    defaultSubStyle: sub,
    iconPath: '',
    id,
    name: `Path ${id}`,
    slots: [
      ...rows.map((perks, index) => {
        return { perks, type: index === 0 ? 'kKeyStone' : 'kMixedRegularSplashable' }
      }),
      ...[[5005], [5008], [5001, 5011]].map((perks) => {
        return { perks, type: 'kStatMod' }
      }),
    ],
  }
})

export const HOW = ['by its event', 'when asked again']

export const QUEUES_WITHOUT_SLOTS: [string, object][] = [
  ['ARAM, which says nothing of them', { gameMode: 'ARAM', mapId: 12, queueId: 450 }],
  [
    'Co-op vs. AI, which says it has none',
    { gameMode: 'SWIFTPLAY', queueId: 870, showPositionSelector: false, showQuickPlaySlotSelection: false },
  ],
  ['a queue whose catalog says it has none', { gameMode: 'SWIFTPLAY', queueId: 900 }],
]

export const CATALOG = [
  {
    category: 'PvP',
    description: 'A',
    gameMode: 'SWIFTPLAY',
    id: 900,
    mapId: 11,
    showPositionSelector: false,
    showQuickPlaySlotSelection: false,
  },
  {
    category: 'PvP',
    description: 'B',
    gameMode: 'BRAWL',
    id: 901,
    mapId: 11,
    showPositionSelector: true,
    showQuickPlaySlotSelection: true,
  },
].map((queue) => {
  return { ...queue, queueAvailability: 'Available' }
})

export interface LobbyCall {
  body: unknown
  path: string
}

type RequestMethod = Parameters<MockLcuTransport['request']>[1]

export interface InterceptedRequest {
  body: unknown
  method: NonNullable<RequestMethod>
  path: string
}

export interface LobbyHarnessState {
  calls: LobbyCall[]
  dispose: (() => void) | null
  goTo: (url: string) => Promise<void>
  holdReleases: (() => void)[]
  holds: Map<string, Promise<void>>
  queryClient: QueryClient
  queryDefaults: DefaultOptions['queries']
  reads: Map<string, number>
  realTransport: LcuTransport | null
  replies: Map<string, number>
  showRunesTab: (isShown: boolean, other?: 'picks') => void
  transport: MockLcuTransport
}

function noopShow(): void {
  // Replaced on mount by RunesOrPicksTab
}

export const lobbyHarness: LobbyHarnessState = {
  calls: [],
  dispose: null,
  goTo: async () => {},
  holdReleases: [],
  holds: new Map(),
  queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  queryDefaults: { retry: false },
  reads: new Map(),
  realTransport: null,
  replies: new Map(),
  showRunesTab: noopShow,
  transport: createMockLcuTransport(),
}

export function getActiveTransport(): LcuTransport | MockLcuTransport {
  return lobbyHarness.realTransport ?? lobbyHarness.transport
}

export function disposeLobbyMount(): void {
  lobbyHarness.dispose?.()
  lobbyHarness.dispose = null
  flush()
  document.body.replaceChildren()
}

export function setupLobbyHarness(): void {
  beforeEach(async () => {
    vi.useFakeTimers()
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()

    vi.stubGlobal('fetch', async () => {
      throw new Error('offline')
    })

    await i18n.changeLanguage('en')
    lobbyHarness.calls = []
    lobbyHarness.queryDefaults = { retry: false }
    lobbyHarness.realTransport = null
    lobbyHarness.reads = new Map()
    lobbyHarness.replies = new Map()
    lobbyHarness.holds = new Map()
    lobbyHarness.holdReleases = []
    lobbyHarness.showRunesTab = noopShow
    lobbyHarness.transport = createMockLcuTransport()

    interceptRequest(async (next, { body, method, path }): Promise<LcuResult> => {
      if (method !== 'GET') {
        lobbyHarness.calls.push({ body, path: `${method} ${path}` })
        await lobbyHarness.holds.get(`${method} ${path}`)

        return { content: null, status: lobbyHarness.replies.get(`${method} ${path}`) ?? 200 }
      }

      const count = (lobbyHarness.reads.get(path) ?? 0) + 1
      const status = lobbyHarness.replies.get(path)

      lobbyHarness.reads.set(path, count)

      // As the client had it when asked, however late it comes
      const answer = status === undefined ? await next(path, method, body) : { content: null, status }

      await (lobbyHarness.holds.get(`GET ${path} #${count}`) ?? lobbyHarness.holds.get(`GET ${path}`))

      return answer
    })

    useAccountStore.setState({ puuid: undefined })
    useChampSelectFiltersStore.getState().reset()
    useUiStore.setState(initialUiStoreState)
    useRelayStore.setState(createInitialRelayStoreState())
    useStickyLobbyStore.getState().clearStickyLobby()
    resetNavigationForTest({ screen: { screen: 'lobby' } })
  })

  afterEach(async () => {
    try {
      for (const release of lobbyHarness.holdReleases) {
        release()
      }

      lobbyHarness.holdReleases = []
      lobbyHarness.holds.clear()

      await settle(0)
      disposeLobbyMount()
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
}

const MICROTASK_FLUSH_PASSES = 4
const MAX_MICROTASK_SETTLE_PASSES = 4
const SETTLE_READS_STEP_MS = 25
const MAX_SETTLE_READS_STEPS = 400

async function flushMicrotasks(): Promise<void> {
  for (let pass = 0; pass < MICROTASK_FLUSH_PASSES; pass += 1) {
    await Promise.resolve()
  }
}

export async function settle(ms = 30): Promise<void> {
  flush()

  if (vi.isFakeTimers()) {
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(ms)
    await flushMicrotasks()
  } else {
    await new Promise((resolve) => {
      setTimeout(resolve, ms)
    })
  }

  flush()
}

function parseSlotKey(value: string | null): SlotKey {
  return value === 'second' ? 'second' : 'first'
}

function parseQuickPlayPart(value: string | null): QuickPlayPart {
  switch (value) {
    case 'position': {
      return 'position'
    }

    case 'rune': {
      return 'rune'
    }

    case 'spells': {
      return 'spells'
    }

    default: {
      return 'champion'
    }
  }
}

function parseTestUrl(url: string): AppScreen {
  const parsed = new URL(url, 'http://localhost')

  switch (parsed.pathname) {
    case '/connected/lobby': {
      return { screen: 'lobby' }
    }

    case '/connected/create-lobby': {
      return { screen: 'create-lobby' }
    }

    case '/connected/champ-select': {
      return { screen: 'champ-select' }
    }

    case '/connected/select-position': {
      return { screen: 'select-position', slot: parseSlotKey(parsed.searchParams.get('slot')) }
    }

    case '/connected/quick-play': {
      return {
        option: parsed.searchParams.get('option') === '1' ? 1 : 0,
        part: parseQuickPlayPart(parsed.searchParams.get('part')),
        screen: 'quick-play',
        slot: parseSlotKey(parsed.searchParams.get('slot')),
      }
    }

    default: {
      return { screen: 'connect' }
    }
  }
}

export function readRadioLabel(radio: HTMLInputElement): string | null | undefined {
  return radio.labels?.[0]?.textContent ?? radio.closest('label')?.textContent
}

export function queryRadios(scope: ParentNode = document): HTMLInputElement[] {
  return [...scope.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
}

export function queryCheckedRadios(scope: ParentNode = document): HTMLInputElement[] {
  return [...scope.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')]
}

export function readFirstSlot(body: unknown): Record<string, unknown> | undefined {
  if (!Array.isArray(body)) {
    return undefined
  }

  const first: unknown = body[0]

  return isRecord(first) ? first : undefined
}

export function readSlotPerkIds(body: unknown): unknown {
  const perks = readFirstSlot(body)?.perks

  if (typeof perks !== 'string') {
    return undefined
  }

  const parsed: unknown = JSON.parse(perks)

  return isRecord(parsed) ? parsed.perkIds : undefined
}

export function createLobby(
  gameConfig: object,
  { me = {}, members = [], ...lobby }: { me?: object; members?: object[] } & object = {},
) {
  const local = { ...ME, ...me }

  return {
    canStartActivity: true,
    gameConfig: { gameMode: 'CLASSIC', mapId: 11, maxTeamSize: 5, queueId: 400, ...gameConfig },
    localMember: local,
    members: [local, ...members],
    partyType: 'closed',
    ...lobby,
  }
}

export function createSwiftLobby(me: object) {
  const slot = { championId: 103, perks: '', positionPreference: 'MIDDLE', skinId: 0, spell1: 4, spell2: 14 }

  return createLobby(
    { gameMode: 'SWIFTPLAY', queueId: 480, showQuickPlaySlotSelection: true },
    { me: { isLeader: false, playerSlots: [slot, slot], ...me }, members: [{ ...FRIEND, isLeader: true }] },
  )
}

export function createCustomLobby({ bots = [{}], ...lobby }: { bots?: object[]; me?: object; members?: object[] } = {}) {
  return createLobby(
    {
      customLobbyName: 'My game',
      customTeam100: [ME],
      customTeam200: bots.map((bot) => {
        return {
          botChampionId: 1,
          botId: 'Bot_1',
          botPosition: 'MIDDLE',
          botUuid: 'uuid-1',
          gameName: 'Annie',
          isBot: true,
          ...bot,
        }
      }),
      isCustom: true,
      queueId: 3100,
    },
    lobby,
  )
}

export async function render(component: () => JSX.Element, url = '/connected/lobby'): Promise<void> {
  lobbyHarness.dispose?.()
  lobbyHarness.dispose = null

  const initialScreen = parseTestUrl(url)
  const initialPath = screenToPath(initialScreen)

  resetNavigationForTest({ screen: initialScreen })

  lobbyHarness.goTo = async (next) => {
    useNavigationStore.getState().replaceScreen(parseTestUrl(next), { transition: false })
    flush()
    await settle(60)
  }

  lobbyHarness.queryClient = new QueryClient({ defaultOptions: { queries: lobbyHarness.queryDefaults } })

  const container = document.createElement('div')
  const Screen = component

  document.body.append(container)

  function TestNavigation() {
    const navigation = useNavigationStore()

    return (
      <Show fallback={<main>{screenToPath(navigation.screen)}</main>} when={screenToPath(navigation.screen) === initialPath}>
        <Screen />
      </Show>
    )
  }

  const [relayClient] = createSignal(null)
  const [relayState] = createSignal<RelayClientState>(RelayClientState.CONNECTED)
  const [relayTransport] = createSignal(null)

  lobbyHarness.dispose = mountSolid(() => {
    return (
      <QueryClientProvider client={lobbyHarness.queryClient}>
        <RelayClientContext value={{ client: relayClient, state: relayState, transport: relayTransport }}>
          <ToastProvider closeLabel="Close">
            <TestNavigation />
          </ToastProvider>
        </RelayClientContext>
      </QueryClientProvider>
    )
  }, container)

  flush()
  await settle(60)
}

export async function openLobby(lobby: object, phase = 'Lobby'): Promise<void> {
  lobbyHarness.transport.setState(LcuPaths.lobby.lobby, lobby)
  lobbyHarness.transport.mockGameflowPhase(phase)

  if (phase === 'Matchmaking') {
    lobbyHarness.transport.mockQueueSearch({ isCurrentlyInQueue: true, searchState: 'Searching' })
  }

  await render(LobbyScreen)
}

// Opened from the lobby, which already has it
export async function openScreen(Screen: () => JSX.Element, url: string): Promise<void> {
  await render(() => {
    // As App does
    useLcuCacheClear()

    const activeTransport = useSharedLCUTransport()
    const lobbyQuery = useQuery(() => {
      return createLcuQueryOptions(lobbySessionDescriptor, activeTransport())
    })

    return (
      <Show when={lobbyQuery.isSuccess}>
        <Screen />
      </Show>
    )
  }, url)
}

export function hold(path: string): () => Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()

  lobbyHarness.holds.set(path, promise)
  lobbyHarness.holdReleases.push(resolve)

  return async () => {
    lobbyHarness.holds.delete(path)
    resolve()
    await settle()
  }
}

export async function emit(path: string, content: unknown, status = 200): Promise<void> {
  lobbyHarness.transport.emitUpdate(path, content, status)
  flush()
  await settle()
}

export function findButton(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find((button) => {
    return (button.getAttribute('aria-label') ?? button.textContent) === name && button.closest('[inert]') === null
  })
}

export async function click(name: string): Promise<void> {
  const button = findButton(name)

  if (!button || button.disabled) {
    throw new Error(`No button to click: ${name}`)
  }

  button.click()
  flush()
  await settle()
}

export function findSheetButton(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((button) => {
    return button.textContent === name && button.closest('[inert]') === null
  })
}

export async function clickInSheet(name: string): Promise<void> {
  const button = findSheetButton(name)

  if (!button || button.disabled) {
    throw new Error(`No button to click in the sheet: ${name}`)
  }

  button.click()
  flush()
  await settle()
}

export function readAlerts(): string[] {
  return [...document.querySelectorAll('[role="alert"]')].flatMap((alert) => {
    return alert.closest('[inert]') === null ? [alert.textContent ?? ''] : []
  })
}

export function readCalls(): string[] {
  return lobbyHarness.calls.map(({ path }) => {
    return path
  })
}

export function interceptRequest(
  wrap: (next: MockLcuTransport['request'], request: InterceptedRequest) => Promise<LcuResult>,
): void {
  const previous = { ...lobbyHarness.transport }

  lobbyHarness.transport.request = (path, method, body) => {
    return wrap(
      (...nextArgs) => {
        return previous.request(...nextArgs)
      },
      { body, method: method ?? 'GET', path },
    )
  }
}

export function Recommender() {
  return (
    <RuneRecommender
      open
      championId={103}
      isApplying={false}
      mapId={12}
      position=""
      onApply={() => {}}
      onOpenChange={() => {}}
    />
  )
}

export function RunesOrPicksTab() {
  const [tab, setTab] = createSignal<'picks' | 'runes' | undefined>('runes')
  const [slot, setSlot] = createSignal<HTMLDivElement | null>(null)
  const champSelect = useChampSelect()
  const context = useChampSelectContext(champSelect)
  const companions = useCompanionEditor(champSelect, context)
  const emotes = useEmoteEditor(champSelect, context)

  lobbyHarness.showRunesTab = (isShown, other) => {
    setTab(isShown ? 'runes' : other)
    flush()
  }

  return (
    <>
      <Show when={tab() === 'runes'}>
        <RunesPanel actionSlot={slot()} champSelect={champSelect} />
      </Show>

      <Show when={tab() === 'picks'}>
        <PicksPanel
          hasWards
          actionSlot={slot()}
          champSelect={champSelect}
          companions={companions}
          contextId={context.id}
          emotes={emotes}
          isPickingCards={false}
          isStarting={false}
          onOpenTab={() => {}}
        />
      </Show>

      <div ref={setSlot} />
    </>
  )
}

export function Panel() {
  const champSelect = useChampSelect()

  return <RunesPanel actionSlot={null} champSelect={champSelect} />
}

export function createChampSelectSession({ championId = 103, gameId = 1, queueId = 450 } = {}) {
  return {
    actions: [],
    benchEnabled: true,
    gameId,
    localPlayerCellId: 0,
    myTeam: [{ assignedPosition: '', cellId: 0, championId, summonerId: 9 }],
    queueId,
    theirTeam: [],
    timer: { adjustedTimeLeftInPhase: 30_000, phase: 'FINALIZATION', totalTimeInPhase: 30_000 },
  }
}

export async function confirmSheet(): Promise<void> {
  await clickInSheet('Confirm')
}

export async function openRunesTab(isShown: boolean): Promise<void> {
  lobbyHarness.showRunesTab(isShown)
  await settle()
}

export async function openChampSelectTab(tab: 'picks' | 'runes'): Promise<void> {
  lobbyHarness.showRunesTab(tab === 'runes', 'picks')
  await settleReads()
}

export async function recoverPerksRead(delayMs: number): Promise<void> {
  lobbyHarness.replies.clear()

  // Back in the panel, it's already asking
  if (findButton('Retry')?.disabled === false) {
    await click('Retry')
  }

  await settle(delayMs)
}

export async function tellCurrentPage(current: object | null): Promise<void> {
  const currentPath = LcuPaths.perks.currentPage

  if (current) {
    lobbyHarness.transport.setState(currentPath, current)
  } else {
    lobbyHarness.replies.set(currentPath, 404)
  }

  void lobbyHarness.queryClient.refetchQueries({ queryKey: perksCurrentPageDescriptor.queryKey })
  await settle(current ? 30 : 400)
  lobbyHarness.replies.delete(currentPath)
}

export async function pressRadio(name: string): Promise<void> {
  queryRadios()
    .find((radio) => {
      return readRadioLabel(radio) === name
    })
    ?.click()

  flush()
  await settle()
}

export async function closeSheet(): Promise<void> {
  document.querySelector<HTMLElement>('[role="dialog"] button[aria-label="Back"]')?.click()
  flush()
  await settle(500)
}

export function readUsedPages(usePath: string): unknown[] {
  return lobbyHarness.calls.flatMap(({ body, path }) => {
    return path === usePath ? [body] : []
  })
}

export function readPickedRadios(): (string | null | undefined)[] {
  return queryCheckedRadios().map((radio) => {
    return readRadioLabel(radio)
  })
}

export function readRadioRows(): (string | null | undefined)[] {
  return queryRadios().map((radio) => {
    return readRadioLabel(radio)
  })
}

export function countPathReads(path: string): number {
  return lobbyHarness.reads.get(path) ?? 0
}

export async function pickSheetRune(perkId: number): Promise<void> {
  const buttons = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')]

  buttons
    .find((button) => {
      return button.getAttribute('aria-label') === String(perkId) || button.textContent === String(perkId)
    })
    ?.click()

  flush()
  await settle()
}

export async function settleReads(): Promise<void> {
  await settle(0)

  for (let pass = 1; pass < MAX_MICROTASK_SETTLE_PASSES && lobbyHarness.queryClient.isFetching() > 0; pass += 1) {
    await settle(0)
  }

  for (let step = 0; step < MAX_SETTLE_READS_STEPS && lobbyHarness.queryClient.isFetching() > 0; step += 1) {
    await settle(SETTLE_READS_STEP_MS)
  }
}

export function findKeystone(): Element | null {
  return document.querySelector(`button[aria-label="${i18n.t('champSelect.rune')}"] img`)
}

export function canGoOn(): boolean {
  return (findButton('Confirm') ?? findButton('Retry'))?.disabled === false
}

export function holdNextRead(path: string, next = 1): () => Promise<void> {
  return hold(`GET ${path} #${(lobbyHarness.reads.get(path) ?? 0) + next}`)
}

export function readCurrentPageId(): number | undefined {
  return lobbyHarness.queryClient.getQueryData<{ id: number }>(perksCurrentPageDescriptor.queryKey)?.id
}

export function findDialogFriend(name: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="dialog"] input[type="checkbox"]')].find(
    (element) => {
      const label = element instanceof HTMLInputElement ? element.labels?.[0]?.textContent : undefined

      return (
        element.getAttribute('aria-label') ??
        label ??
        element.closest('label')?.textContent ??
        element.textContent
      )?.includes(name)
    },
  )
}

export async function pickDialogFriend(name: string): Promise<void> {
  findDialogFriend(name)?.click()
  flush()
  await settle()
}

export async function pressOption(name: string): Promise<void> {
  const option = [...document.querySelectorAll<HTMLElement>('main button, main input[type="radio"]')].find((element) => {
    const label = element instanceof HTMLInputElement ? readRadioLabel(element) : undefined

    return [element.getAttribute('aria-label'), element.textContent, label, element.closest('label')?.textContent].some(
      (text) => {
        return text?.startsWith(name)
      },
    )
  })

  if (!option) {
    throw new Error(`Nothing to pick: ${name}`)
  }

  option.click()
  flush()
  await settle()
}

export function readScreen(): string | null | undefined {
  return document.querySelector('main')?.textContent
}

// How the phone hears of a change made from the PC: by its event, or only once it asks again
export async function changeFromPc(lobby: object, how: string): Promise<void> {
  if (how === 'by its event') {
    await emit(LcuPaths.lobby.lobby, lobby)
  } else {
    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, lobby)
  }
}

export async function editQuickPlayPageAgain(name: string): Promise<void> {
  await pressOption(name)
  await click(`Edit ${name}`)
  findInSheet('5011')?.click()
  flush()
  await settle()
}

export async function leaveAndReturnQuickPlay(): Promise<void> {
  await emit(LcuPaths.lobby.lobby, { ...createQuickPlayOption(''), partyId: 'B' })
  await emit(LcuPaths.lobby.lobby, createQuickPlayOption(''))
}

export async function openQuickPlayRunes(perks: string, pages: object[]): Promise<void> {
  lobbyHarness.transport.setState(LcuPaths.perks.pages, pages)
  lobbyHarness.transport.setState(LcuPaths.lobby.lobby, createQuickPlayOption(perks))
  await openScreen(QuickPlayScreen, '/connected/quick-play?option=0&part=rune&slot=first')
}

export async function openQuickPlayPicker(part: string): Promise<void> {
  await openScreen(QuickPlayScreen, `/connected/quick-play?option=0&part=${part}&slot=first`)
}

export async function openPageRecommender(): Promise<void> {
  queryRadios()[0]?.click()
  flush()
  await settle()
  await click('Recommender')
}

export function createPerkPage(id: number, selectedPerkIds: number[]) {
  return {
    id,
    isActive: true,
    isEditable: true,
    name: `Page ${id}`,
    order: id,
    primaryStyleId: 8000,
    selectedPerkIds,
    subStyleId: 8400,
  }
}

export function createQuickPlayOption(perks: string, championId = 103) {
  const slot = { championId, perks, positionPreference: 'MIDDLE', skinId: 0, spell1: 4, spell2: 14 }

  return { ...createSwiftLobby({ playerSlots: [slot, { ...slot, championId: 22 }] }), partyId: 'A' }
}

export async function changePerkPages(pages: object[], how: string): Promise<void> {
  if (how === 'by its event') {
    await emit(LcuPaths.perks.pages, pages)
  } else {
    lobbyHarness.transport.setState(LcuPaths.perks.pages, pages)
  }
}

export function readMainMarkedRadios(): (string | null | undefined)[] {
  return [...document.querySelectorAll<HTMLInputElement>('main input[type="radio"]:checked')].map((radio) => {
    return readRadioLabel(radio)
  })
}

export function readSentSlotPerks(): unknown[] {
  return lobbyHarness.calls.map(({ body }) => {
    return readSlotPerkIds(body)
  })
}

export function isConfirmable(): boolean {
  return findButton('Confirm')?.disabled === false
}

export function keepPage7Saves(after: (page: unknown) => unknown[]): void {
  interceptRequest(async (next, { body, method, path }) => {
    const answer = await next(path, method, body)

    if (method === 'PUT' && path === LcuPaths.perks.page(7)) {
      lobbyHarness.transport.emitUpdate(LcuPaths.perks.pages, after(body))
    }

    return answer
  })
}

export function findInSheet(label: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => {
    return button.getAttribute('aria-label') === label
  })
}

export function expectListWithError(): void {
  expect(findSheetButton('Confirm')).toBeUndefined()

  const alerts = document.querySelectorAll('[role="alert"]')

  expect(alerts).toHaveLength(1)
  expect(alerts[0]?.textContent).toBe("Couldn't save your pick.")
  expect(alerts[0]?.closest('[aria-hidden="true"], [inert]')).toBeNull()
}

export async function searchAndStop(): Promise<void> {
  await emit(LcuPaths.matchmaking.search, { isCurrentlyInQueue: true, searchState: 'Searching' })
  await emit(LcuPaths.matchmaking.search, { isCurrentlyInQueue: false, searchState: 'Canceled' })
}

export function readChampionTiles(): string[] {
  return [...document.querySelectorAll('[aria-label="Champion"] button, [aria-label="Campeón"] button')].map((tile) => {
    return tile.textContent ?? ''
  })
}

export function readSearchSuggestions(): string[] {
  return [...document.querySelectorAll('[role="dialog"] li')].map((item) => {
    return item.textContent ?? ''
  })
}

export async function typeIntoField(field: HTMLInputElement | null | undefined, value: string): Promise<void> {
  if (!field) {
    throw new Error('No field')
  }

  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flush()
  await settle()
}

export function readSearchField(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('input[enterkeyhint="search"]')
}

export function readSheetSearchField(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('[role="dialog"] input')
}

export function setWindowHeight(height: number): void {
  vi.stubGlobal('innerHeight', height)
  globalThis.dispatchEvent(new Event('resize'))
}

export function readToastFoot(): string {
  return document.documentElement.style.getPropertyValue('--toast-screen-foot')
}

export async function openQuickPlayPart(part: string, slot = 'first'): Promise<void> {
  await lobbyHarness.goTo(`/connected/quick-play?option=0&part=${part}&slot=${slot}`)
}

export function readLastSentSlot(): object | undefined {
  return readFirstSlot(lobbyHarness.calls.at(-1)?.body)
}

export function createDraftLobby(me: object = {}, gameConfig: object = {}) {
  return { ...createLobby(gameConfig, { me }), partyId: 'A' }
}

export async function openPositionPicker(lobby: object = createDraftLobby()): Promise<void> {
  lobbyHarness.transport.setState(LcuPaths.gameQueues.queues, CATALOG)
  lobbyHarness.transport.setState(LcuPaths.lobby.lobby, lobby)
  lobbyHarness.transport.mockGameflowPhase('Lobby')
  await openScreen(SelectPositionScreen, '/connected/select-position?slot=first')
  await pressOption('Top')
  await pressOption('Middle')
}

export function connectRealTransport(): void {
  const client = new MockRelayClient()
  const previous = { ...lobbyHarness.transport }

  client.send = async (payload) => {
    const [opcode, id, path, method, body] = JSON.parse(payload)

    if (opcode === MobileOpcode.REQUEST) {
      void previous.request(path, method, body).then(({ content, status }) => {
        client.emitData([MobileOpcode.RESPONSE, id, status, content])
      })
    }
  }

  lobbyHarness.transport.emitUpdate = (path, content, status = 200) => {
    previous.emitUpdate(path, content, status)
    client.emitData([MobileOpcode.UPDATE, path, status, content])
  }

  lobbyHarness.realTransport = new LcuTransport(client)
}

export function createAramGameflow(suppressRunesMasteriesPerks: boolean) {
  return { gameData: { gameId: 1, queue: { id: 450 } }, map: { id: 12, properties: { suppressRunesMasteriesPerks } } }
}

export async function pickBraumFromInviteSheet(): Promise<void> {
  await click('Invite Player')

  findDialogFriend('Braum')?.click()
  flush()
  await settle()
}
