import { type JSX, render as mountSolid, Show } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'

import { LcuPaths, type LcuResult, MobileOpcode } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { type DefaultOptions, onlineManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import {
  champSelectSessionDescriptor,
  createLcuQueryOptions,
  gameflowSessionDescriptor,
  lobbySessionDescriptor,
  perksCurrentPageDescriptor,
} from '@/core/lcu/queries'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { type AppScreen, resetNavigationForTest, screenToPath, type SlotKey, useNavigationStore } from '@/core/navigation'
import { LcuTransport } from '@/core/relay/lcu-transport'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useAccountStore } from '@/core/state/account-store'
import { createInitialRelayStoreState, useRelayStore } from '@/core/state/relay-store'
import { initialUiStoreState, useUiStore } from '@/core/state/ui-store'
import { Puuid, SummonerId } from '@/core/types/branded'
import { useChampSelect } from '@/features/champ-select'
import { useChampSelectFiltersStore } from '@/features/champ-select/champ-select-filters-store'
import { ChampionGrid } from '@/features/champ-select/components/champion-grid'
import { RuneRecommender } from '@/features/champ-select/components/rune-recommender'
import { TurnNotifications } from '@/features/champ-select/components/turn-notifications'
import { useChampSelectContext } from '@/features/champ-select/hooks/use-champ-select-context'
import { useCompanionEditor } from '@/features/champ-select/hooks/use-companion-editor'
import { useEmoteEditor } from '@/features/champ-select/hooks/use-emote-editor'
import { useGameflowNavigation } from '@/features/gameflow/hooks/use-gameflow-navigation'
import { useStickyLobbyStore } from '@/features/lobby/lobby-store'
import { ChatInviteButton } from '@/features/social/components/chat-invite-button'
import { i18n } from '@/i18n'
import { isRecord } from '@/lib/type-guards'
import { PicksPanel } from '@/screens/champ-select/components/picks-panel'
import { RunesPanel } from '@/screens/champ-select/components/runes-panel'
import { LobbyScreen } from '@/screens/lobby/lobby-screen'
import { QuickPlayScreen } from '@/screens/quick-play/quick-play-screen'
import { SelectPositionScreen } from '@/screens/select-position/select-position-screen'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

import { MockRelayClient } from '../helpers/mock-relay-client'

import type { QuickPlayPart } from '@/features/lobby/utils/quick-play-slots'

const ME = {
  allowedInviteOthers: true,
  firstPositionPreference: 'UNSELECTED',
  gameName: 'Me',
  isLeader: true,
  secondPositionPreference: 'UNSELECTED',
  summonerId: 9,
}
const FRIEND = { ...ME, gameName: 'Ahri', isLeader: false, summonerId: 1 }
const SEARCH = LcuPaths.lobby.matchmakingSearch
const READY = LcuPaths.lobby.quickplayMemberData
const RUNES = '/lol-perks/v1/recommended-pages/champion/103/position/NONE/map/12'
const BOT_PATH = '/lol-lobby/v1/lobby/custom/bots/Bot_1/uuid-1/200'
// The paths of the rune editor
const STYLES = [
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

let dispose: (() => void) | null = null
let transport: MockLcuTransport
// The app's own over what `transport` answers, for what depends on how it observes
let realTransport: LcuTransport | null = null
// How many times each path was read
let reads = new Map<string, number>()
let calls: { body: unknown; path: string }[] = []
// What the client answers to a write or, by path alone, to a read; 200 unless it's here
let replies = new Map<string, number>()
// Answers held until let go
let holds = new Map<string, Promise<void>>()
let holdReleases: (() => void)[] = []
let queryClient: QueryClient
// The app has none, so it asks again for what fails
let queryDefaults: DefaultOptions['queries'] = { retry: false }
// To another screen and back, as Back and the lobby's tiles do
let goTo: (url: string) => Promise<void>

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return () => {
        return realTransport ?? transport
      }
    },
  }
})

async function settle(ms = 30): Promise<void> {
  flush()

  await new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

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

function readRadioLabel(radio: HTMLInputElement): string | null | undefined {
  return radio.labels?.[0]?.textContent ?? radio.closest('label')?.textContent
}

function queryRadios(scope: ParentNode = document): HTMLInputElement[] {
  return [...scope.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
}

function queryCheckedRadios(scope: ParentNode = document): HTMLInputElement[] {
  return [...scope.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')]
}

function readFirstSlot(body: unknown): Record<string, unknown> | undefined {
  if (!Array.isArray(body)) {
    return undefined
  }

  const first: unknown = body[0]

  return isRecord(first) ? first : undefined
}

function readSlotPerkIds(body: unknown): unknown {
  const perks = readFirstSlot(body)?.perks

  if (typeof perks !== 'string') {
    return undefined
  }

  const parsed: unknown = JSON.parse(perks)

  return isRecord(parsed) ? parsed.perkIds : undefined
}

function createLobby(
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

function createSwiftLobby(me: object) {
  const slot = { championId: 103, perks: '', positionPreference: 'MIDDLE', skinId: 0, spell1: 4, spell2: 14 }

  return createLobby(
    { gameMode: 'SWIFTPLAY', queueId: 480, showQuickPlaySlotSelection: true },
    { me: { isLeader: false, playerSlots: [slot, slot], ...me }, members: [{ ...FRIEND, isLeader: true }] },
  )
}

function createCustomLobby({ bots = [{}], ...lobby }: { bots?: object[]; me?: object; members?: object[] } = {}) {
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

async function render(component: () => JSX.Element, url = '/connected/lobby'): Promise<void> {
  dispose?.()
  dispose = null

  const initialScreen = parseTestUrl(url)
  const initialPath = screenToPath(initialScreen)

  resetNavigationForTest({ screen: initialScreen })

  goTo = async (next) => {
    useNavigationStore.getState().replaceScreen(parseTestUrl(next), { transition: false })
    flush()
    await settle(60)
  }

  queryClient = new QueryClient({ defaultOptions: { queries: queryDefaults } })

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

  dispose = mountSolid(() => {
    return (
      <QueryClientProvider client={queryClient}>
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

async function openLobby(lobby: object, phase = 'Lobby'): Promise<void> {
  transport.setState(LcuPaths.lobby.lobby, lobby)
  transport.mockGameflowPhase(phase)

  if (phase === 'Matchmaking') {
    transport.mockQueueSearch({ isCurrentlyInQueue: true, searchState: 'Searching' })
  }

  await render(LobbyScreen)
}

// Opened from the lobby, which already has it
async function openScreen(Screen: () => JSX.Element, url: string): Promise<void> {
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

function hold(path: string): () => Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()

  holds.set(path, promise)
  holdReleases.push(resolve)

  return async () => {
    holds.delete(path)
    resolve()
    await settle()
  }
}

async function emit(path: string, content: unknown, status = 200): Promise<void> {
  transport.emitUpdate(path, content, status)
  flush()
  await settle()
}

function findButton(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find((button) => {
    return (button.getAttribute('aria-label') ?? button.textContent) === name && button.closest('[inert]') === null
  })
}

async function click(name: string): Promise<void> {
  const button = findButton(name)

  if (!button || button.disabled) {
    throw new Error(`No button to click: ${name}`)
  }

  button.click()
  flush()
  await settle()
}

function findSheetButton(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((button) => {
    return button.textContent === name && button.closest('[inert]') === null
  })
}

async function clickInSheet(name: string): Promise<void> {
  const button = findSheetButton(name)

  if (!button || button.disabled) {
    throw new Error(`No button to click in the sheet: ${name}`)
  }

  button.click()
  flush()
  await settle()
}

function readAlerts(): string[] {
  return [...document.querySelectorAll('[role="alert"]')].flatMap((alert) => {
    return alert.closest('[inert]') === null ? [alert.textContent ?? ''] : []
  })
}

function readCalls(): string[] {
  return calls.map(({ path }) => {
    return path
  })
}

type RequestMethod = Parameters<MockLcuTransport['request']>[1]

interface InterceptedRequest {
  body: unknown
  method: NonNullable<RequestMethod>
  path: string
}

let showRunesTab: (isShown: boolean, other?: 'picks') => void = noopShow

function interceptRequest(wrap: (next: MockLcuTransport['request'], request: InterceptedRequest) => Promise<LcuResult>): void {
  const previous = { ...transport }

  transport.request = (path, method, body) => {
    return wrap(
      (...nextArgs) => {
        return previous.request(...nextArgs)
      },
      { body, method: method ?? 'GET', path },
    )
  }
}

function Recommender() {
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

function RunesOrPicksTab() {
  const [tab, setTab] = createSignal<'picks' | 'runes' | undefined>('runes')
  const [slot, setSlot] = createSignal<HTMLDivElement | null>(null)
  const champSelect = useChampSelect()
  const context = useChampSelectContext(champSelect)
  const companions = useCompanionEditor(champSelect, context)
  const emotes = useEmoteEditor(champSelect, context)

  showRunesTab = (isShown, other) => {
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

function Panel() {
  const champSelect = useChampSelect()

  return <RunesPanel actionSlot={null} champSelect={champSelect} />
}

function createChampSelectSession({ championId = 103, gameId = 1, queueId = 450 } = {}) {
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

async function confirmSheet(): Promise<void> {
  await clickInSheet('Confirm')
}

function noopShow(): void {
  // Replaced on mount by Tab
}

async function openRunesTab(isShown: boolean): Promise<void> {
  showRunesTab(isShown)
  await settle()
}

async function openChampSelectTab(tab: 'picks' | 'runes'): Promise<void> {
  showRunesTab(tab === 'runes', 'picks')
  await settleReads()
}

async function recoverPerksRead(delayMs: number): Promise<void> {
  replies.clear()

  // Back in the panel, it's already asking
  if (findButton('Retry')?.disabled === false) {
    await click('Retry')
  }

  await settle(delayMs)
}

async function tellCurrentPage(current: object | null): Promise<void> {
  const currentPath = LcuPaths.perks.currentPage

  if (current) {
    transport.setState(currentPath, current)
  } else {
    replies.set(currentPath, 404)
  }

  void queryClient.refetchQueries({ queryKey: perksCurrentPageDescriptor.queryKey })
  await settle(current ? 30 : 400)
  replies.delete(currentPath)
}

async function pressRadio(name: string): Promise<void> {
  queryRadios()
    .find((radio) => {
      return readRadioLabel(radio) === name
    })
    ?.click()

  flush()
  await settle()
}

async function closeSheet(): Promise<void> {
  document.querySelector<HTMLElement>('[role="dialog"] button[aria-label="Back"]')?.click()
  flush()
  await settle(500)
}

function readUsedPages(usePath: string): unknown[] {
  return calls.flatMap(({ body, path }) => {
    return path === usePath ? [body] : []
  })
}

function readPickedRadios(): (string | null | undefined)[] {
  return queryCheckedRadios().map((radio) => {
    return readRadioLabel(radio)
  })
}

function readRadioRows(): (string | null | undefined)[] {
  return queryRadios().map((radio) => {
    return readRadioLabel(radio)
  })
}

function countPathReads(path: string): number {
  return reads.get(path) ?? 0
}

async function pickSheetRune(perkId: number): Promise<void> {
  const buttons = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')]

  buttons
    .find((button) => {
      return button.getAttribute('aria-label') === String(perkId) || button.textContent === String(perkId)
    })
    ?.click()

  flush()
  await settle()
}

async function settleReads(): Promise<void> {
  do {
    await settle(100)
  } while (queryClient.isFetching() > 0)
}

function findKeystone(): Element | null {
  return document.querySelector(`button[aria-label="${i18n.t('champSelect.rune')}"] img`)
}

function canGoOn(): boolean {
  return (findButton('Confirm') ?? findButton('Retry'))?.disabled === false
}

function holdNextRead(path: string, next = 1): () => Promise<void> {
  return hold(`GET ${path} #${(reads.get(path) ?? 0) + next}`)
}

function readCurrentPageId(): number | undefined {
  return queryClient.getQueryData<{ id: number }>(perksCurrentPageDescriptor.queryKey)?.id
}

function findDialogFriend(name: string): HTMLElement | undefined {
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

async function pickDialogFriend(name: string): Promise<void> {
  findDialogFriend(name)?.click()
  flush()
  await settle()
}

async function editQuickPlayPageAgain(name: string): Promise<void> {
  await pressOption(name)
  await click(`Edit ${name}`)
  findInSheet('5011')?.click()
  flush()
  await settle()
}

async function leaveAndReturnQuickPlay(): Promise<void> {
  await emit(LcuPaths.lobby.lobby, { ...createQuickPlayOption(''), partyId: 'B' })
  await emit(LcuPaths.lobby.lobby, createQuickPlayOption(''))
}

async function openQuickPlayRunes(perks: string, pages: object[]): Promise<void> {
  transport.setState(LcuPaths.perks.pages, pages)
  transport.setState(LcuPaths.lobby.lobby, createQuickPlayOption(perks))
  await openScreen(QuickPlayScreen, '/connected/quick-play?option=0&part=rune&slot=first')
}

async function openQuickPlayPicker(part: string): Promise<void> {
  await openScreen(QuickPlayScreen, `/connected/quick-play?option=0&part=${part}&slot=first`)
}

async function openPageRecommender(): Promise<void> {
  queryRadios()[0]?.click()
  flush()
  await settle()
  await click('Recommender')
}

function createPerkPage(id: number, selectedPerkIds: number[]) {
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

function createQuickPlayOption(perks: string, championId = 103) {
  const slot = { championId, perks, positionPreference: 'MIDDLE', skinId: 0, spell1: 4, spell2: 14 }

  return { ...createSwiftLobby({ playerSlots: [slot, { ...slot, championId: 22 }] }), partyId: 'A' }
}

async function changePerkPages(pages: object[], how: string): Promise<void> {
  if (how === 'by its event') {
    await emit(LcuPaths.perks.pages, pages)
  } else {
    transport.setState(LcuPaths.perks.pages, pages)
  }
}

function readMainMarkedRadios(): (string | null | undefined)[] {
  return [...document.querySelectorAll<HTMLInputElement>('main input[type="radio"]:checked')].map((radio) => {
    return readRadioLabel(radio)
  })
}

function readSentSlotPerks(): unknown[] {
  return calls.map(({ body }) => {
    return readSlotPerkIds(body)
  })
}

function isConfirmable(): boolean {
  return findButton('Confirm')?.disabled === false
}

function keepPage7Saves(after: (page: unknown) => unknown[]): void {
  interceptRequest(async (next, { body, method, path }) => {
    const answer = await next(path, method, body)

    if (method === 'PUT' && path === LcuPaths.perks.page(7)) {
      transport.emitUpdate(LcuPaths.perks.pages, after(body))
    }

    return answer
  })
}

function findInSheet(label: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => {
    return button.getAttribute('aria-label') === label
  })
}

function expectListWithError(): void {
  expect(findSheetButton('Confirm')).toBeUndefined()

  const alerts = document.querySelectorAll('[role="alert"]')

  expect(alerts).toHaveLength(1)
  expect(alerts[0]?.textContent).toBe("Couldn't save your pick.")
  expect(alerts[0]?.closest('[aria-hidden="true"], [inert]')).toBeNull()
}

async function searchAndStop(): Promise<void> {
  await emit(LcuPaths.matchmaking.search, { isCurrentlyInQueue: true, searchState: 'Searching' })
  await emit(LcuPaths.matchmaking.search, { isCurrentlyInQueue: false, searchState: 'Canceled' })
}

function readChampionTiles(): string[] {
  return [...document.querySelectorAll('[aria-label="Champion"] button, [aria-label="Campeón"] button')].map((tile) => {
    return tile.textContent ?? ''
  })
}

function readSearchSuggestions(): string[] {
  return [...document.querySelectorAll('[role="dialog"] li')].map((item) => {
    return item.textContent ?? ''
  })
}

async function typeIntoField(field: HTMLInputElement | null | undefined, value: string): Promise<void> {
  if (!field) {
    throw new Error('No field')
  }

  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flush()
  await settle()
}

function readSearchField(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('input[enterkeyhint="search"]')
}

function readSheetSearchField(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>('[role="dialog"] input')
}

function setWindowHeight(height: number): void {
  vi.stubGlobal('innerHeight', height)
  globalThis.dispatchEvent(new Event('resize'))
}

function readToastFoot(): string {
  return document.documentElement.style.getPropertyValue('--toast-screen-foot')
}

async function openQuickPlayPart(part: string, slot = 'first'): Promise<void> {
  await goTo(`/connected/quick-play?option=0&part=${part}&slot=${slot}`)
}

function readLastSentSlot(): object | undefined {
  return readFirstSlot(calls.at(-1)?.body)
}

function createDraftLobby(me: object = {}, gameConfig: object = {}) {
  return { ...createLobby(gameConfig, { me }), partyId: 'A' }
}

function connectRealTransport(): void {
  const client = new MockRelayClient()
  const previous = { ...transport }

  client.send = async (payload) => {
    const [opcode, id, path, method, body] = JSON.parse(payload)

    if (opcode === MobileOpcode.REQUEST) {
      void previous.request(path, method, body).then(({ content, status }) => {
        client.emitData([MobileOpcode.RESPONSE, id, status, content])
      })
    }
  }

  transport.emitUpdate = (path, content, status = 200) => {
    previous.emitUpdate(path, content, status)
    client.emitData([MobileOpcode.UPDATE, path, status, content])
  }

  realTransport = new LcuTransport(client)
}

function createAramGameflow(suppressRunesMasteriesPerks: boolean) {
  return { gameData: { gameId: 1, queue: { id: 450 } }, map: { id: 12, properties: { suppressRunesMasteriesPerks } } }
}

async function pickBraumFromInviteSheet(): Promise<void> {
  await click('Invite Player')

  findDialogFriend('Braum')?.click()
  flush()
  await settle()
}

beforeEach(async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()

  vi.stubGlobal('fetch', async () => {
    throw new Error('offline')
  })

  await i18n.changeLanguage('en')
  calls = []
  queryDefaults = { retry: false }
  realTransport = null
  reads = new Map()
  replies = new Map()
  holds = new Map()
  holdReleases = []
  showRunesTab = noopShow
  transport = createMockLcuTransport()

  interceptRequest(async (next, { body, method, path }): Promise<LcuResult> => {
    if (method !== 'GET') {
      calls.push({ body, path: `${method} ${path}` })
      await holds.get(`${method} ${path}`)

      return { content: null, status: replies.get(`${method} ${path}`) ?? 200 }
    }

    const count = (reads.get(path) ?? 0) + 1
    const status = replies.get(path)

    reads.set(path, count)

    // As the client had it when asked, however late it comes
    const answer = status === undefined ? await next(path, method, body) : { content: null, status }

    await (holds.get(`GET ${path} #${count}`) ?? holds.get(`GET ${path}`))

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
  for (const release of holdReleases) {
    release()
  }

  holdReleases = []
  holds.clear()

  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })

  dispose?.()
  dispose = null
  flush()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('what the client rejects says so beside its button, which tries again', () => {
  test.each(['en', 'es'])('quitting the queue (%s)', async (language) => {
    await i18n.changeLanguage(language)
    await openLobby(createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }), 'Matchmaking')
    replies.set(`DELETE ${SEARCH}`, 500)
    await click(i18n.t('queue.quit'))
    expect(readAlerts()).toEqual([i18n.t('lobby.errors.leaveQueueFailed')])

    replies.clear()
    await click(i18n.t('queue.quit'))
    expect(readAlerts()).toEqual([])
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`, `DELETE ${SEARCH}`])
  })

  test('the message goes once the search ends some other way', async () => {
    await openLobby(createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }), 'Matchmaking')
    replies.set(`DELETE ${SEARCH}`, 500)
    await click('Quit')
    transport.emitUpdate(LcuPaths.matchmaking.search, null, 404)
    transport.emitUpdate(LcuPaths.gameflow.phase, 'Lobby')
    await settle()

    expect(findButton('Quit')).toBeUndefined()
    expect(readAlerts()).toEqual([])
  })

  test.each(['en', 'es'])("Swift Play's ready, and taking it back (%s)", async (language) => {
    await i18n.changeLanguage(language)
    replies.set(`PUT ${READY}`, 500)
    await openLobby(createSwiftLobby({}))
    await click(i18n.t('lobby.quickPlay.ready'))
    expect(readAlerts()).toEqual([i18n.t('lobby.errors.readyFailed')])

    replies.clear()
    await click(i18n.t('lobby.quickPlay.ready'))
    expect(readAlerts()).toEqual([])

    transport.emitUpdate(LcuPaths.lobby.lobby, createSwiftLobby({ memberData: { isPlayerReady: 'true' } }))
    await settle()
    replies.set(`PUT ${READY}`, 500)
    await click(i18n.t('lobby.quickPlay.cancelReady'))
    expect(readAlerts()).toEqual([i18n.t('lobby.errors.cancelReadyFailed')])

    replies.clear()
    await click(i18n.t('lobby.quickPlay.cancelReady'))
    expect(readAlerts()).toEqual([])

    expect(
      calls.map(({ body }) => {
        return body
      }),
    ).toEqual([{ isPlayerReady: 'true' }, { isPlayerReady: 'true' }, { isPlayerReady: null }, { isPlayerReady: null }])

    replies.set(`PUT ${READY}`, 500)
    await click(i18n.t('lobby.quickPlay.cancelReady'))
    expect(readAlerts()).toHaveLength(1)

    // Taken back from the PC: nothing left to say
    transport.emitUpdate(LcuPaths.lobby.lobby, createSwiftLobby({}))
    await settle()
    expect(readAlerts()).toEqual([])
  })

  test.each(['en', 'es'])('leaving the end of the match (%s)', async (language) => {
    await i18n.changeLanguage(language)
    replies.set(`POST ${LcuPaths.endOfGame.dismissStats}`, 500)
    await openLobby(createLobby({}), 'EndOfGame')
    await click(i18n.t('common.back'))
    expect(readAlerts()).toEqual([i18n.t('lobby.errors.leaveMatchFailed')])

    replies.clear()
    await click(i18n.t('common.back'))
    expect(readAlerts()).toEqual([])
    expect(calls).toHaveLength(2)
  })
})

describe('roles are asked for where the client asks', () => {
  test.each([
    ['URF', { gameMode: 'URF', queueId: 1900, showPositionSelector: false }, true],
    ['Co-op vs. AI', { gameMode: 'SWIFTPLAY', queueId: 890, showPositionSelector: false }, true],
    // Its bots come under Swift Play's game mode, without its two options
    [
      'Co-op vs. AI Intro',
      { gameMode: 'SWIFTPLAY', queueId: 870, showPositionSelector: false, showQuickPlaySlotSelection: false },
      true,
    ],
    ['draft', { queueId: 400, showPositionSelector: true }, false],
    ['Nexus Blitz', { gameMode: 'NEXUSBLITZ', queueId: 1300, showPositionSelector: true }, false],
    ['Ultimate Spellbook', { gameMode: 'ULTBOOK', queueId: 1400, showPositionSelector: true }, false],
    ['a lobby that does not say, in a queue that does', { gameMode: 'URF', queueId: 900 }, true],
    ['a lobby that says otherwise than its queue', { gameMode: 'URF', queueId: 900, showPositionSelector: true }, false],
    ['neither saying', { queueId: 400 }, false],
    // Each option on its own: this one asks for Swift Play's champions, not for positions
    ['slots alone', { gameMode: 'BRAWL', queueId: 2300, showPositionSelector: false, showQuickPlaySlotSelection: true }, false],
  ])('%s', async (_name, gameConfig, canSearch) => {
    transport.setState(LcuPaths.gameQueues.queues, [
      {
        category: 'PvP',
        description: 'URF',
        gameMode: 'URF',
        id: 900,
        mapId: 11,
        queueAvailability: 'Available',
        showPositionSelector: false,
        showQuickPlaySlotSelection: false,
      },
    ])

    await openLobby(createLobby(gameConfig))

    expect(findButton('Find match')?.disabled).toBe(!canSearch)
  })
})

describe("a custom game's owner", () => {
  test('shows the localized practice tool title when the client echoes the default name', async () => {
    const lobby = createCustomLobby()

    await i18n.changeLanguage('es')
    await openLobby({
      ...lobby,
      gameConfig: { ...lobby.gameConfig, customLobbyName: 'Practice Tool', gameMode: 'PRACTICETOOL', queueId: 3140 },
    })
    expect(document.body.textContent).toContain('Herramienta de práctica')
  })

  test('leaves it only after confirming, even alone, and hears why it failed', async () => {
    await openLobby(createCustomLobby())
    await click('Leave lobby')
    expect(calls).toEqual([])
    expect(document.body.textContent).toContain('Leave the lobby?')

    replies.set(`DELETE ${LcuPaths.lobby.lobby}`, 500)
    await click('Leave')
    expect(readCalls()).toEqual([`DELETE ${LcuPaths.lobby.lobby}`])
    await settle(300)
    expect(readAlerts()).toEqual(['Failed to leave the lobby.'])
  })

  test('starts it straight away, without a search', async () => {
    await openLobby(createCustomLobby())
    await click('Start game')

    expect(readCalls()).toEqual([`POST ${LcuPaths.lobby.customStartChampSelect}`])
  })

  test('takes a bot out as the client does', async () => {
    await openLobby(createCustomLobby())
    await click('Remove Annie')

    expect(readCalls()).toEqual([`DELETE ${BOT_PATH}`])
  })

  test('has no way to take out a bot the client does not identify', async () => {
    await openLobby(createCustomLobby({ bots: [{ botUuid: undefined }] }))

    expect(document.body.textContent).toContain('Annie')
    expect(findButton('Remove Annie')).toBeUndefined()
  })

  test('invites while there is a seat', async () => {
    await openLobby(createCustomLobby())
    await click('Invite Player')
    expect(useUiStore.getState().isLobbyInviteOverlayOpen).toBe(true)
  })

  test.each([
    ['it is full', { isLobbyFull: true }, {}],
    ['its players are all it takes', { maxLobbySize: 1 }, {}],
    ['the client does not let them', {}, { allowedInviteOthers: false }],
  ])('cannot invite when %s', async (_name, gameConfig, me) => {
    const lobby = createCustomLobby({ me })

    await openLobby({ ...lobby, gameConfig: { ...lobby.gameConfig, ...gameConfig } })

    expect(findButton('Invite Player')?.disabled).toBe(true)
  })

  test('takes out the bot of the row, among others of its champion and in either team', async () => {
    const lobby = createCustomLobby({ bots: [{ gameName: 'Annie A' }, { botUuid: 'uuid-2', gameName: 'Annie B' }] })
    const customTeam100 = [ME, { botChampionId: 1, botId: 'Bot_1', botUuid: 'uuid-3', gameName: 'Annie C', isBot: true }]

    await openLobby({ ...lobby, gameConfig: { ...lobby.gameConfig, customTeam100 } })
    await click('Remove Annie B')
    await click('Remove Annie C')

    expect(readCalls()).toEqual([
      `DELETE ${LcuPaths.lobby.customBots}/Bot_1/uuid-2/200`,
      `DELETE ${LcuPaths.lobby.customBots}/Bot_1/uuid-3/100`,
    ])
  })

  test('keeps a bot the client would not take out, says so and can try again', async () => {
    await openLobby(createCustomLobby())
    replies.set(`DELETE ${BOT_PATH}`, 500)
    await click('Remove Annie')

    expect(document.body.textContent).toContain('Something went wrong.')
    expect(findButton('Remove Annie')?.disabled).toBe(false)

    replies.clear()
    await click('Remove Annie')
    expect(readCalls()).toEqual([`DELETE ${BOT_PATH}`, `DELETE ${BOT_PATH}`])
  })

  test('closes the teams once it starts, and opens them again if it did not', async () => {
    await openLobby(createCustomLobby())
    replies.set(`POST ${LcuPaths.lobby.customStartChampSelect}`, 500)
    await click('Start game')
    expect(findButton('Remove Annie')?.disabled).toBe(false)

    replies.clear()
    await click('Start game')
    expect(findButton('Remove Annie')?.disabled).toBe(true)
    expect(findButton('Start game')?.disabled).toBe(true)
  })
})

test("a custom game's guest has none of the owner's tools", async () => {
  await openLobby(
    createCustomLobby({ me: { allowedInviteOthers: false, isLeader: false }, members: [{ ...FRIEND, isLeader: true }] }),
  )

  expect(findButton('Remove Annie')).toBeUndefined()
  expect(findButton('Invite Player')?.disabled).toBe(true)
  expect(findButton('Start game')?.disabled).toBe(true)
  await click('Leave lobby')
  expect(calls).toEqual([])
  expect(document.body.textContent).toContain('Leave the lobby?')
})

describe('the rune recommender in ARAM', () => {
  const PAGE = {
    keystone: { id: 8010, recommendationDescriptor: 'Conqueror' },
    perks: [{ id: 8010 }],
    position: 'NONE',
    primaryPerkStyleId: 8000,
    secondaryPerkStyleId: 8400,
    summonerSpellIds: [4, 32],
  }

  test("asks for the map's pages without a position, as the client does", async () => {
    transport.setState(RUNES, [PAGE])
    await render(Recommender)

    expect(queryRadios()).toHaveLength(1)
    expect(findButton('Confirm')?.disabled).toBe(false)
  })

  test('tells an error, which can be tried again, from an empty answer', async () => {
    replies.set(RUNES, 500)
    await render(Recommender)
    expect(readAlerts()).toEqual(['Something went wrong.'])

    replies.clear()
    transport.setState(RUNES, [])
    await click('Retry')
    expect(readAlerts()).toEqual([])
    expect(document.body.textContent).toContain('No recommendations')
  })

  const MINE = {
    id: 7,
    isActive: true,
    isEditable: true,
    name: 'Mine',
    order: 0,
    primaryStyleId: 8000,
    selectedPerkIds: [8010],
    subStyleId: 8400,
  }
  const PRESET = { ...MINE, id: 8, isEditable: false, name: 'Preset' }

  async function openPanel(
    queueId: number,
    gameflow: { gameId?: number; id?: number; mapId?: number; suppressed?: unknown } | null,
  ): Promise<void> {
    transport.setState(LcuPaths.perks.pages, [MINE, PRESET])
    transport.setState(LcuPaths.perks.currentPage, MINE)
    transport.setState(LcuPaths.champSelect.session, createChampSelectSession({ queueId }))
    transport.setState(RUNES, [PAGE])

    if (gameflow) {
      transport.setState(LcuPaths.gameflow.session, {
        gameData: { gameId: gameflow.gameId, queue: gameflow.id === undefined ? undefined : { id: gameflow.id } },
        map: { id: gameflow.mapId ?? 12, properties: { suppressRunesMasteriesPerks: gameflow.suppressed } },
      })
    } else {
      replies.set(LcuPaths.gameflow.session, 500)
    }

    await render(Panel)
  }

  test.each([
    [2400, true],
    [2400, undefined],
    [450, true],
  ] as const)('hides the whole rune panel in queue %s with suppression %s', async (id, suppressed) => {
    await openPanel(id, { id, suppressed })

    expect(findButton('Recommender')).toBeUndefined()
    expect(findButton('Edit Mine')).toBeUndefined()
    expect(document.querySelector('[role="radiogroup"]')).toBeNull()
    expect(readCalls()).toEqual([])
  })

  test.each([
    ['the map allows it', { id: 450, suppressed: false }],
    ['the map does not say', { id: 450 }],
    ['the client does not answer', null],
    ['only the last game, in another queue, hid them', { id: 2400, suppressed: true }],
    ['only the last game, in the same queue, hid them', { gameId: 77, id: 450, suppressed: true }],
    ['what hid them does not say which game it is', { mapId: 11, suppressed: true }],
  ])('stays when %s', async (_name, gameflow) => {
    await openPanel(450, gameflow)
    expect(findButton('Edit Mine')).toBeDefined()
    await click('Recommender')

    expect(queryRadios(document.querySelector('[role="dialog"]') ?? document)).toHaveLength(1)
    expect(readAlerts()).toEqual([])
  })

  test("waits for the map instead of asking for Summoner's Rift", async () => {
    const requestedPaths: string[] = []

    interceptRequest((next, { body, method, path }) => {
      requestedPaths.push(path)

      return next(path, method, body)
    })

    await render(() => {
      return (
        <RuneRecommender
          open
          championId={103}
          isApplying={false}
          mapId={null}
          position=""
          onApply={() => {}}
          onOpenChange={() => {}}
        />
      )
    })

    expect(document.querySelector('[role="status"], [aria-label="Loading"], [aria-label="Loading..."]')).not.toBeNull()

    expect(
      requestedPaths.filter((path) => {
        return path.includes('recommended-pages')
      }),
    ).toEqual([])
  })

  test.each([
    ['an error with an empty list', [], 500],
    ['an error with pages', [PAGE], 500],
    ['pages that are not pages', [{}], 200],
    ['an answer that is no list', { errorCode: 'RPC_ERROR' }, 200],
    ['no such answer', { errorCode: 'RESOURCE_NOT_FOUND' }, 404],
  ])('%s is an error, not an empty or a good answer', async (_name, content, status) => {
    transport.setState(RUNES, content, status)
    await render(Recommender)

    expect(readAlerts()).toEqual(['Something went wrong.'])
    expect(document.body.textContent).not.toContain('No recommendations')
    expect(findButton('Confirm')?.disabled).toBe(true)
  })

  test('pages that failed to load again cannot be confirmed until they do', async () => {
    transport.setState(RUNES, [PAGE])
    await render(Recommender)
    expect(findButton('Confirm')?.disabled).toBe(false)

    replies.set(RUNES, 500)
    await queryClient.invalidateQueries()
    await settle()
    expect(readAlerts()).toEqual(['Something went wrong.'])
    expect(queryRadios()).toHaveLength(0)
    expect(findButton('Confirm')?.disabled).toBe(true)

    replies.clear()
    await click('Retry')
    expect(readAlerts()).toEqual([])
    expect(findButton('Confirm')?.disabled).toBe(false)
  })

  const SAVE = `PUT ${LcuPaths.perks.page(7)}`
  const USE = `PUT ${LcuPaths.perks.currentPage}`
  const SPELLS = `PATCH ${LcuPaths.champSelect.mySelection}`

  test('its pages cannot be confirmed while they are asked for again', async () => {
    transport.setState(RUNES, [PAGE])
    await render(Recommender)

    const release = hold(`GET ${RUNES}`)

    void queryClient.invalidateQueries()
    await settle()
    expect(findSheetButton('Confirm')?.disabled).toBe(true)

    await release()
    expect(findSheetButton('Confirm')?.disabled).toBe(false)
  })

  test('writes the page it opened on, makes it the current one, and only then sets the spells', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')

    const release = hold(USE)

    await confirmSheet()
    expect(readCalls()).toEqual([SAVE, USE])

    await release()
    expect(readCalls()).toEqual([SAVE, USE, SPELLS])
    expect(calls[2]?.body).toEqual({ spell1Id: 4, spell2Id: 32 })
  })

  test("another page made current from the PC doesn't change the one it writes", async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    transport.setState(LcuPaths.perks.currentPage, PRESET)
    await queryClient.invalidateQueries({ queryKey: ['lcu'] })
    await settle()

    const release = hold(USE)

    await confirmSheet()
    transport.setState(LcuPaths.perks.currentPage, MINE)
    await release()

    expect(readCalls()).toEqual([SAVE, USE, SPELLS])
    expect(calls[1]?.body).toBe(7)
  })

  test.each([
    ['is no longer editable', [{ ...MINE, isEditable: false }, PRESET]],
    ['is gone', [PRESET]],
  ])('writes nothing when the page %s in the client', async (_name, pages) => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    transport.setState(LcuPaths.perks.pages, pages)
    await confirmSheet()

    expect(calls).toEqual([])
    expect(document.body.textContent).toContain('Something went wrong.')
  })

  test.each([
    ['the champion changes', createChampSelectSession({ championId: 22 }), 200],
    ['another game starts', createChampSelectSession({ gameId: 2 }), 200],
    ['champ select ends', null, 404],
  ])('stops at the page when %s while it saves', async (_name, session, status) => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')

    const release = hold(SAVE)

    await confirmSheet()
    // No second tap meanwhile
    expect(findSheetButton('Confirm')?.disabled).toBe(true)
    await emit(LcuPaths.champSelect.session, session, status)
    await release()

    expect(readCalls()).toEqual([SAVE])
  })

  test('its editor saves the page and makes it the current one, and says in its sheet what fails', async () => {
    const mine = { ...MINE, selectedPerkIds: [8010, 9111, 9104, 8014, 8446, 8451, 5005, 5008, 5001] }

    transport.setState(LcuPaths.perks.styles, STYLES)
    await openPanel(450, { id: 450, suppressed: false })
    await emit(LcuPaths.perks.pages, [mine, PRESET])
    await queryClient.invalidateQueries({ queryKey: ['lcu'] })
    await settle()
    await click('Edit Mine')
    replies.set(SAVE, 500)
    await confirmSheet()
    expect(readCalls()).toEqual([SAVE])
    expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe("Couldn't save your pick.")

    replies.clear()
    await confirmSheet()
    await settle(500)
    expect(readCalls()).toEqual([SAVE, SAVE, USE])
    expect(calls[1]?.body).toEqual(mine)
    expect(findSheetButton('Confirm')).toBeUndefined()
  })

  describe('left while its editor saves', () => {
    const RUNES_FULL = [8010, 9111, 9104, 8014, 8446, 8451, 5005, 5008, 5001]
    const SEVEN = { ...MINE, name: 'Seven', selectedPerkIds: RUNES_FULL }
    const EIGHT = { ...SEVEN, id: 8, name: 'Eight' }
    const SAVE_8 = `PUT ${LcuPaths.perks.page(8)}`
    const PAGES = `GET ${LcuPaths.perks.pages}`

    async function listEight(current: object): Promise<void> {
      transport.setState(LcuPaths.perks.styles, STYLES)
      transport.setState(LcuPaths.perks.pages, [SEVEN, EIGHT])
      transport.setState(LcuPaths.perks.currentPage, current)
      transport.setState(LcuPaths.champSelect.session, createChampSelectSession({}))
      transport.setState(RUNES, [PAGE])

      // The client makes current what it's sent
      interceptRequest(async (next, { body, method, path }) => {
        const answer = await next(path, method, body)

        if (method === 'PUT' && path === LcuPaths.perks.currentPage && answer.status === 200) {
          transport.emitUpdate(path, body === 7 ? SEVEN : EIGHT)
        }

        return answer
      })

      await render(RunesOrPicksTab)
      await pressRadio('Eight')
    }

    async function editEight(current: object): Promise<void> {
      await listEight(current)
      await click('Edit Eight')
    }

    test('an editor stays closed after its page becomes editable again', async () => {
      using warn = vi.spyOn(console, 'warn')

      await editEight(SEVEN)
      expect(findSheetButton('Confirm')).toBeDefined()

      transport.setState(LcuPaths.perks.pages, [SEVEN, { ...EIGHT, isEditable: false }])
      await queryClient.invalidateQueries({ queryKey: ['lcu'] })
      await settle(500)
      expect(document.body.textContent).toContain('Something went wrong.')

      transport.setState(LcuPaths.perks.pages, [SEVEN, EIGHT])
      await queryClient.invalidateQueries({ queryKey: ['lcu'] })
      await settle()
      expect(findSheetButton('Confirm')).toBeUndefined()
      expect(findButton('Edit Eight')).toBeDefined()
      expect(warn).not.toHaveBeenCalled()
    })

    test('a pick follows later PC changes once confirmed with the sheet closed', async () => {
      await editEight(SEVEN)
      await tellCurrentPage(EIGHT)
      await tellCurrentPage(SEVEN)
      await closeSheet()
      expect(readPickedRadios()).toEqual(['Eight'])

      await tellCurrentPage(EIGHT)
      await tellCurrentPage(SEVEN)
      expect(readPickedRadios()).toEqual(['Seven'])
    })

    test('picking the current page again releases the local override', async () => {
      await listEight(SEVEN)
      await pressRadio('Seven')
      expect(readPickedRadios()).toEqual(['Seven'])

      await tellCurrentPage(EIGHT)
      expect(readPickedRadios()).toEqual(['Eight'])
    })

    // Editing 8, with 7 in use and a client that keeps what it's sent, and has no page it was told to delete
    async function editPage8WithKeep(): Promise<void> {
      queryDefaults = {
        retryDelay: (count: number) => {
          return 100 * 2 ** count
        },
      }

      await editEight(SEVEN)

      interceptRequest(async (next, { body, method, path }) => {
        const answer = await next(path, method, body)

        if (path === LcuPaths.perks.page(8) && answer.status === 200) {
          transport.setState(LcuPaths.perks.pages, [SEVEN, body])
        }

        return answer
      })
    }

    async function savePage8Shard(): Promise<void> {
      await editPage8WithKeep()
      await pickSheetRune(5011)
      replies.set(LcuPaths.perks.pages, 500)
      await confirmSheet()
    }

    test.each([
      ['the page is saved', 200],
      ['the page is saved', 500],
      ['the pages are read again', 200],
    ])('makes no page current over the next one: %s (%i)', async (stage, status) => {
      await editEight(EIGHT)
      replies.set(SAVE_8, status)

      const release = hold(stage === 'the page is saved' ? SAVE_8 : `${PAGES} #${(reads.get(LcuPaths.perks.pages) ?? 0) + 1}`)

      await confirmSheet()
      await closeSheet()
      await pressRadio('Seven')

      if (stage === 'the pages are read again') {
        // Which of them there are isn't known until then
        expect(findButton('Confirm')?.disabled).toBe(true)
        await release()
      }

      await click('Confirm')
      expect(readUsedPages(USE)).toEqual([7])
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE])
      expect(readUsedPages(USE)).toEqual([7])
      expect(readPickedRadios()).toEqual(['Seven'])
      expect(document.body.textContent).not.toContain('Something went wrong.')
      expect(readAlerts()).toEqual([])
    })

    test.each([200, 500])('leaves the next editor alone once the page is on its way to be current (%i)', async (status) => {
      await editEight(SEVEN)
      replies.set(USE, status)

      const release = hold(USE)

      await confirmSheet()
      expect(readCalls()).toEqual([SAVE_8, USE])
      // Nor twice
      findSheetButton('Confirm')?.click()
      await settle()
      expect(readCalls()).toEqual([SAVE_8, USE])
      await closeSheet()
      await pressRadio('Seven')
      await click('Edit Seven')
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE])
      expect(findSheetButton('Confirm')?.disabled).toBe(false)
      expect(document.body.textContent).not.toContain('Something went wrong.')
      await confirmSheet()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE, SAVE, USE])
      expect(readUsedPages(USE)).toEqual([8, 7])
    })

    test.each([200, 500])('from another tab makes nothing current, nor saves twice once back (%i)', async (status) => {
      await editEight(SEVEN)
      replies.set(SAVE_8, status)

      const release = hold(SAVE_8)

      await confirmSheet()
      showRunesTab(false)
      showRunesTab(true)
      await settle(100)
      await pressRadio('Eight')
      expect(findButton('Edit Eight')?.disabled).toBe(true)
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8])
      await click('Edit Eight')
      expect(findSheetButton('Confirm')?.disabled).toBe(false)
      expect(readAlerts()).toEqual([])
    })

    describe('saved, with the pages not told again', () => {
      // The client answers the write, but not the read that follows it
      async function saveUnread(reply: LcuResult): Promise<() => void> {
        await editEight(SEVEN)

        let isUnread = false

        interceptRequest(async (next, { body, method, path }) => {
          const answer = await next(path, method, body)

          if (path === LcuPaths.perks.page(8)) {
            isUnread = true
          }

          return isUnread && path === LcuPaths.perks.pages ? reply : answer
        })

        await confirmSheet()
        await settle(500)

        return () => {
          isUnread = false
        }
      }

      const FAILED: [string, LcuResult][] = [
        ['a failure', { content: { errorCode: 'RPC_ERROR', httpStatus: 500 }, status: 500 }],
        ['a good answer without a list', { content: { errorCode: 'RPC_ERROR' }, status: 200 }],
      ]

      test.each(FAILED)('says so and keeps the list, to use it without saving it twice: %s', async (_name, reply) => {
        const recover = await saveUnread(reply)

        expect(readCalls()).toEqual([SAVE_8])
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(findSheetButton('Confirm')).toBeUndefined()
        expect(readRadioRows()).toEqual(['Seven', 'Eight'])
        expect(readPickedRadios()).toEqual(['Eight'])

        // Still nothing to go by
        await click('Retry')
        expect(findButton('Edit Eight')?.disabled).toBe(true)
        expect(findButton('Confirm')).toBeUndefined()

        recover()
        await click('Retry')
        expect(readAlerts()).toEqual([])
        await click('Confirm')
        await settle(100)
        expect(readCalls()).toEqual([SAVE_8, USE])
        expect(readUsedPages(USE)).toEqual([8])
        expect(readPickedRadios()).toEqual(['Eight'])
      })

      test("a read that fails once is asked again, as the app's queries are, and the page is used", async () => {
        queryDefaults = {}

        const recover = await saveUnread({ content: null, status: 500 })

        expect(readCalls()).toEqual([SAVE_8])
        recover()
        await settle(1200)
        expect(readCalls()).toEqual([SAVE_8, USE])
        expect(readUsedPages(USE)).toEqual([8])
        expect(document.body.textContent).not.toContain('Something went wrong.')
      })

      test.each<[string, object[]]>([
        ['none', []],
        ['the others', [SEVEN]],
      ])('makes no page current that a good answer leaves out: %s', async (_name, pages) => {
        await saveUnread({ content: pages, status: 200 })
        expect(readCalls()).toEqual([SAVE_8])
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(findSheetButton('Confirm')).toBeUndefined()
        expect(readRadioRows()).toHaveLength(pages.length)
      })
    })

    // Asked again three times, as the app's queries are, only sooner
    describe('with pages the client has not confirmed', () => {
      const STAGES = ['while they are asked again', 'once that failed for good'] as const
      const WAYS = ['closing its sheet', 'from another tab'] as const
      const READ_FAILED = 1000
      const OTHER_KEYSTONE = 8005

      describe.each(STAGES)('%s', (stage) => {
        async function reachStage(): Promise<void> {
          if (stage === 'once that failed for good') {
            await settle(READ_FAILED)
          }
        }

        test.each(WAYS)('no editor opens on them, and the next one keeps what was saved: %s', async (way) => {
          await savePage8Shard()
          await reachStage()

          if (way === 'closing its sheet') {
            await closeSheet()
          } else {
            await openRunesTab(false)
            await openRunesTab(true)
            await pressRadio('Eight')
          }

          expect(readRadioRows()).toEqual(['Seven', 'Eight'])
          expect(findButton('Edit Eight')?.disabled).toBe(true)
          await click('Edit Eight').catch(() => {})
          expect(findSheetButton('Confirm')).toBeUndefined()
          await recoverPerksRead(READ_FAILED)
          await click('Edit Eight')
          await pickSheetRune(OTHER_KEYSTONE)
          await confirmSheet()
          await settle(100)
          expect(readCalls()).toEqual([SAVE_8, SAVE_8, USE])

          expect(calls[1]?.body).toMatchObject({
            selectedPerkIds: [OTHER_KEYSTONE, 9111, 9104, 8014, 8446, 8451, 5005, 5008, 5011],
          })
        })

        test('makes no page current that is gone by the time they are told', async () => {
          await savePage8Shard()
          await reachStage()
          await closeSheet()
          expect(findButton('Confirm')?.disabled ?? true).toBe(true)
          transport.setState(LcuPaths.perks.pages, [SEVEN])
          await recoverPerksRead(READ_FAILED)
          expect(readRadioRows()).toEqual(['Seven'])
          expect(findButton('Confirm')?.disabled).toBe(true)
          expect(readCalls()).toEqual([SAVE_8])
        })

        test('the page in use is only made so once, with the pages to ask for again', async () => {
          await editPage8WithKeep()
          await pickSheetRune(5011)

          const release = hold(USE)

          await confirmSheet()
          replies.set(LcuPaths.perks.pages, 500)
          await release()
          await reachStage()

          if (stage === 'once that failed for good') {
            expect(findSheetButton('Confirm')).toBeUndefined()
            expect(readAlerts()).toEqual(['Something went wrong.'])
          } else {
            await closeSheet()
          }

          await recoverPerksRead(READ_FAILED)
          expect(readAlerts()).toEqual([])
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(findButton('Confirm')?.disabled).toBe(true)
          expect(readUsedPages(USE)).toEqual([8])
          await pressRadio('Seven')
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8, 7])
        })
      })

      test.each([
        ['the old one last', 'from another tab'],
        ['the old one first', 'from another tab'],
        ['the old one last', 'staying'],
        ['the old one first', 'staying'],
      ])('an answer from before does not bring back a page that is gone: %s, %s', async (order, way) => {
        await savePage8Shard()
        await settle(READ_FAILED)
        replies.clear()

        const releaseOld = holdNextRead(LcuPaths.perks.pages, 1)

        await click('Retry')

        if (way !== 'staying') {
          await openRunesTab(false)
        }

        transport.setState(LcuPaths.perks.pages, [SEVEN])

        const releaseNew = holdNextRead(LcuPaths.perks.pages, 1)

        if (way === 'staying') {
          void queryClient.invalidateQueries({ queryKey: ['lcu'] })
          await settle()
        } else {
          await openRunesTab(true)
        }

        const releases = order === 'the old one last' ? [releaseNew, releaseOld] : [releaseOld, releaseNew]

        await releases[0]?.()

        if (order === 'the old one first') {
          // Not even for a while
          expect(findButton('Edit Eight')?.disabled ?? true).toBe(true)
        } else {
          expect(readRadioRows()).toEqual(['Seven'])
        }

        await releases[1]?.()
        expect(readRadioRows()).toEqual(['Seven'])
        expect(readCalls()).toEqual([SAVE_8])
      })

      test('a page the client will not make current is asked for before trying again', async () => {
        await editPage8WithKeep()
        replies.set(USE, 404)
        transport.setState(LcuPaths.perks.pages, [SEVEN, EIGHT])

        const release = hold(USE)

        await confirmSheet()
        transport.setState(LcuPaths.perks.pages, [SEVEN])
        await release()
        await settle(500)
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(readRadioRows()).toEqual(['Seven'])
        expect(findButton('Confirm')?.disabled).toBe(true)
        expect(readCalls()).toEqual([SAVE_8, USE])
      })

      test('a page gone as it is saved closes its editor, which says so', async () => {
        await editPage8WithKeep()
        replies.set(SAVE_8, 404)
        transport.setState(LcuPaths.perks.pages, [SEVEN])
        await confirmSheet()
        await settle(500)
        expect(findSheetButton('Confirm')).toBeUndefined()
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(readRadioRows()).toEqual(['Seven'])
        expect(readCalls()).toEqual([SAVE_8])
      })

      test.each([
        ['as it was', RUNES_FULL, 5011],
        ['with other runes', [OTHER_KEYSTONE, ...RUNES_FULL.slice(1)], 5001],
      ])('an open editor asks again too, and goes on from the page %s', async (_name, selectedPerkIds, shard) => {
        await editPage8WithKeep()
        await pickSheetRune(5011)
        replies.set(LcuPaths.perks.pages, 500)
        void queryClient.invalidateQueries({ queryKey: ['lcu'] })
        await settle()
        expect(findSheetButton('Confirm')?.disabled).toBe(true)
        await settle(READ_FAILED)
        replies.clear()
        transport.setState(LcuPaths.perks.pages, [SEVEN, { ...EIGHT, selectedPerkIds }])
        await clickInSheet('Retry')
        expect(calls).toEqual([])
        await confirmSheet()
        await settle(100)
        expect(readCalls()).toEqual([SAVE_8, USE])
        expect(calls[0]?.body).toMatchObject({ selectedPerkIds: [...selectedPerkIds.slice(0, -1), shard] })
      })
    })

    // Asked again three times too, only sooner
    describe('with the page in use not confirmed by the client', () => {
      const CURRENT = LcuPaths.perks.currentPage
      const FAILURE = { errorCode: 'RPC_ERROR', httpStatus: 500 }

      async function openList(start = editEight): Promise<void> {
        queryDefaults = {
          retryDelay: (count: number) => {
            return 50 * 2 ** count
          },
        }

        transport.setState(LcuPaths.perks.perks, [
          { iconPath: '/lol-game-data/assets/8010.png', id: 8010, longDesc: '', name: '8010' },
        ])

        await start(SEVEN)
      }

      test.each([
        { content: FAILURE, name: 'an error', pagesStatus: 0, status: 500 },
        { content: FAILURE, name: 'an error in a good answer', pagesStatus: 0, status: 200 },
        { content: { ...FAILURE, httpStatus: 404 }, name: 'a missing one', pagesStatus: 0, status: 404 },
        { content: null, name: 'null', pagesStatus: 0, status: 200 },
        { content: null, name: 'no content', pagesStatus: 0, status: 204 },
        { content: { ...SEVEN, id: 2_147_483_648 }, name: 'an id that is not an int32', pagesStatus: 0, status: 200 },
        { content: FAILURE, name: 'an error, and none for the pages either', pagesStatus: 500, status: 500 },
      ])('$name keeps the page it had, which is not made current again', async ({ content, pagesStatus, status }) => {
        await openList()
        await closeSheet()
        replies.set(USE, 404)
        transport.setState(LcuPaths.perks.pages, [SEVEN])

        const release = hold(USE)

        await click('Confirm')
        transport.setState(CURRENT, content, status)

        if (pagesStatus > 0) {
          replies.set(LcuPaths.perks.pages, pagesStatus)
        }

        await release()
        await settleReads()
        await openChampSelectTab('picks')
        expect(findKeystone()).not.toBeNull()
        await openChampSelectTab('runes')
        await pressRadio('Seven')
        replies.clear()
        // The pages alone don't tell
        await click('Retry')
        await settleReads()
        expect(readUsedPages(USE)).toEqual([8])
        transport.setState(CURRENT, SEVEN)
        await click('Retry')
        expect(readPickedRadios()).toEqual(['Seven'])
        expect(readAlerts()).toEqual([])
        expect(canGoOn()).toBe(false)
        expect(readUsedPages(USE)).toEqual([8])
      })

      describe.each([
        ['made current all the same', true],
        ['not made current', false],
      ])('a rejected page, %s', (_name, isUsed) => {
        test.each([
          { fails: false, from: 'the list', order: 'the page in use comes last', path: CURRENT },
          { fails: false, from: 'the list', order: 'the pages come last', path: LcuPaths.perks.pages },
          { fails: true, from: 'the list', order: 'the page in use fails', path: CURRENT },
          { fails: true, from: 'the list', order: 'the pages fail', path: LcuPaths.perks.pages },
          { fails: false, from: 'its editor', order: 'the page in use comes last', path: CURRENT },
          { fails: true, from: 'its editor', order: 'the page in use fails', path: CURRENT },
        ])('is only sent again from $from once that is known: $order', async ({ fails, from, path }) => {
          await openList()

          if (from === 'the list') {
            await closeSheet()
          }

          const sent = from === 'the list' ? [USE] : [SAVE_8, USE]

          replies.set(USE, 500)

          const releaseUse = hold(USE)

          await (from === 'the list' ? click('Confirm') : confirmSheet())
          transport.setState(CURRENT, isUsed ? EIGHT : SEVEN)

          const release = fails ? undefined : hold(`GET ${path} #${(reads.get(path) ?? 0) + 1}`)

          if (fails) {
            replies.set(path, 500)
          }

          await releaseUse()
          await settle(200)
          expect(findSheetButton('Confirm')).toBeUndefined()
          expect(canGoOn()).toBe(false)

          if (release) {
            await release()
          } else {
            await settleReads()
            replies.delete(path)
            await click('Retry')
          }

          replies.clear()
          expect(readCalls()).toEqual(sent)
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(canGoOn()).toBe(!isUsed)

          // Another one, or this one when it wasn't
          await pressRadio(isUsed ? 'Seven' : 'Eight')
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8, isUsed ? 7 : 8])
        })
      })

      test.each(['waiting', 'closing its editor', 'from another tab'])(
        'a page in use, with neither read back, is sent once: %s',
        async (way) => {
          await openList()

          const release = hold(USE)

          await confirmSheet()
          replies.set(CURRENT, 500)
          replies.set(LcuPaths.perks.pages, 500)
          await release()

          if (way === 'closing its editor') {
            await closeSheet()
          } else if (way === 'from another tab') {
            await openChampSelectTab('picks')
            await openChampSelectTab('runes')
          }

          await settleReads()
          replies.clear()
          await click('Retry')
          expect(canGoOn()).toBe(false)
          expect(readCalls()).toEqual([SAVE_8, USE])
          await pressRadio('Seven')
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8, 7])
        },
      )

      // Nor by the pages, which have it as the current one
      describe.each([
        ['a missing one', 404],
        ['null', 200],
        ['no content', 204],
      ])('told as %s', (_answer, status) => {
        test.each([
          ['made current with an error', 500],
          ['made current, and its editor closed', 200],
        ])('a page %s is sent once', async (_name, useStatus) => {
          await openList()
          replies.set(USE, useStatus)

          const release = hold(USE)

          await confirmSheet()
          transport.setState(LcuPaths.perks.pages, [SEVEN, { ...EIGHT, current: true }])
          replies.set(CURRENT, status)
          await release()
          await closeSheet()
          await settleReads()
          expect(findButton('Confirm')).toBeUndefined()
          await click('Retry')
          await settleReads()
          expect(findButton('Confirm')).toBeUndefined()
          await openChampSelectTab('picks')
          expect(findKeystone()).not.toBeNull()
          await openChampSelectTab('runes')
          await pressRadio('Eight')
          replies.clear()
          transport.setState(CURRENT, EIGHT)
          await click('Retry')
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(canGoOn()).toBe(false)
          expect(readCalls()).toEqual([SAVE_8, USE])
          await pressRadio('Seven')
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8, 7])
        })

        test('from the start, none is picked or sent until it is known', async () => {
          replies.set(CURRENT, status)
          await openList(listEight)
          await settleReads()
          expect(findButton('Edit Eight')?.disabled).toBe(true)
          expect(readAlerts()).toHaveLength(1)
          // A remount asks again, with nothing picked
          await openChampSelectTab('picks')
          await openChampSelectTab('runes')
          expect(readPickedRadios()).toEqual([])
          await pressRadio('Eight')
          await click('Retry')
          await settleReads()
          expect(findButton('Confirm')).toBeUndefined()
          expect(readCalls()).toEqual([])
          replies.clear()
          await click('Retry')
          expect(readAlerts()).toEqual([])
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8])
        })
      })

      describe('by the recommender', () => {
        const SENT = [SAVE_8, USE, SPELLS]

        describe.each([
          ['the first one', undefined],
          ['one after a missing one', 404],
          ['one after null', 200],
          ['one after no content', 204],
        ])('a read from before it, %s, does not tell', (_read, status) => {
          test.each([
            ['made current', 200, 'runes'],
            ['made current with an error', 500, 'runes'],
            ['made current, seen from another tab', 200, 'picks'],
            ['made current with an error, seen from another tab', 500, 'picks'],
          ] as const)('%s', async (_name, useStatus, tab) => {
            let release = hold(`GET ${CURRENT}`)

            await openList(async (current) => {
              if (status) {
                await release()
                replies.set(CURRENT, status)
                queryDefaults = { retryDelay: 300 }
              }

              await listEight(current)

              if (status) {
                replies.delete(CURRENT)
                release = hold(`GET ${CURRENT}`)
              }
            })

            await settle(400)
            // The one held has left, with 7 in use
            expect(reads.get(CURRENT)).toBe(status ? 2 : 1)
            await click('Recommender')
            replies.set(USE, useStatus)

            const releaseUse = hold(USE)

            await confirmSheet()

            if (tab === 'picks') {
              showRunesTab(false, 'picks')
            }

            transport.setState(CURRENT, EIGHT)
            await releaseUse()
            await closeSheet()
            await release()
            await settleReads()
            expect(readCurrentPageId()).toBe(8)
            await openChampSelectTab('runes')
            expect(readPickedRadios()).toEqual(['Eight'])
            expect(canGoOn()).toBe(false)
            await pressRadio('Seven')
            await click('Confirm')
            expect(readUsedPages(USE)).toEqual([8, 7])
          })
        })

        test('sets the spells once the page is taken, whatever is still being read', async () => {
          await openList(listEight)
          await click('Recommender')

          // The recommender's own read of the pages comes first
          const releasePages = holdNextRead(LcuPaths.perks.pages, 2)
          const releaseCurrent = holdNextRead(CURRENT)

          await confirmSheet()
          await settle(500)
          expect(readCalls()).toEqual(SENT)
          expect(findSheetButton('Confirm')).toBeUndefined()
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(canGoOn()).toBe(false)
          await releasePages()
          await releaseCurrent()
          await settleReads()
          expect(readCalls()).toEqual(SENT)
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(canGoOn()).toBe(false)
          expect(readAlerts()).toEqual([])
        })

        test.each([
          ['it is left', 200, null],
          ['the champion changes', 200, createChampSelectSession({ championId: 22 })],
          ['the client rejects it', 404, null],
        ])('sets no spells when %s meanwhile', async (name, useStatus, session) => {
          await openList(listEight)
          await click('Recommender')
          replies.set(USE, useStatus)

          const release = hold(USE)

          await confirmSheet()

          if (session) {
            await emit(LcuPaths.champSelect.session, session)
          } else if (name === 'it is left') {
            await openChampSelectTab('picks')
          }

          await release()
          await settleReads()
          expect(readCalls()).toEqual([SAVE_8, USE])
        })

        test.each([
          ['made current all the same', true, [SAVE_8, USE, SAVE_8, SPELLS]],
          ['not made current', false, [SAVE_8, USE, SAVE_8, USE, SPELLS]],
        ])('a rejected page, %s, is only sent again once that is known', async (_name, isUsed, sent) => {
          await openList(listEight)
          await click('Recommender')
          replies.set(USE, 500)
          transport.setState(CURRENT, isUsed ? EIGHT : SEVEN)
          await confirmSheet()
          replies.clear()
          replies.set(CURRENT, 404)
          await confirmSheet()
          expect(readCalls()).toEqual([SAVE_8, USE])
          expect(findSheetButton('Confirm')?.disabled).toBe(false)
          replies.clear()
          await confirmSheet()
          expect(readCalls()).toEqual(sent)
        })

        describe('tried again after the client rejected it', () => {
          const AGAIN = [SAVE_8, USE, SAVE_8]

          // The app asks again for a failed read after a while, by itself
          async function reject(current: object, currentStatus = 200): Promise<void> {
            await openList(async (start) => {
              queryDefaults = { retryDelay: 300 }
              await listEight(start)
            })

            await click('Recommender')
            replies.set(USE, 500)
            transport.setState(CURRENT, current)

            if (currentStatus !== 200) {
              replies.set(CURRENT, currentStatus)
            }

            await confirmSheet()
            replies.clear()
          }

          test.each([
            [
              'the pages are read',
              () => {
                return holdNextRead(LcuPaths.perks.pages)
              },
            ],
            [
              'it is saved',
              () => {
                return hold(SAVE_8)
              },
            ],
            [
              'the page in use is read',
              () => {
                return holdNextRead(CURRENT)
              },
            ],
          ])('stops when the PC makes another current while %s, and goes on once told', async (_stage, holdStage) => {
            await reject(EIGHT, 404)

            const release = holdStage()

            await confirmSheet()
            transport.setState(CURRENT, SEVEN)
            await settle(500)
            await release()
            await settleReads()
            expect(readCalls()).toEqual(AGAIN)
            expect(document.body.textContent).toContain('Something went wrong.')
            expect(readCurrentPageId()).toBe(7)
            await confirmSheet()
            expect(readCalls()).toEqual([...AGAIN, SAVE_8, USE, SPELLS])
            expect(readUsedPages(USE)).toEqual([8, 8])
          })

          test('is not made current twice when it was, after being read', async () => {
            await reject(SEVEN, 404)

            const release = holdNextRead(CURRENT)

            await confirmSheet()
            transport.setState(CURRENT, EIGHT)
            await settle(500)
            await release()
            await settleReads()
            expect(readCalls()).toEqual([...AGAIN, SPELLS])
            expect(readCurrentPageId()).toBe(8)
          })

          test.each(['read', 'still being read'])(
            'found in use, is so in the list and Picks, whatever was %s before',
            async (before) => {
              await openList(listEight)
              await click('Recommender')
              replies.set(USE, 500)

              const release = before === 'read' ? undefined : holdNextRead(CURRENT)

              await confirmSheet()
              replies.clear()
              transport.setState(CURRENT, EIGHT)
              await confirmSheet()
              await release?.()
              await settleReads()
              await settle(500)
              expect(readCalls()).toEqual([...AGAIN, SPELLS])
              expect(findSheetButton('Confirm')).toBeUndefined()
              expect(readPickedRadios()).toEqual(['Eight'])
              expect(canGoOn()).toBe(false)
              expect(readCurrentPageId()).toBe(8)
              await openChampSelectTab('picks')
              await openChampSelectTab('runes')
              expect(readPickedRadios()).toEqual(['Eight'])
            },
          )

          test('unread, leaves the list with Retry, which only reads', async () => {
            await reject(EIGHT)
            replies.set(CURRENT, 404)
            await confirmSheet()
            await closeSheet()
            expect(findButton('Confirm')).toBeUndefined()
            replies.clear()
            await click('Retry')
            await settleReads()
            expect(readPickedRadios()).toEqual(['Eight'])
            expect(canGoOn()).toBe(false)
            expect(readCalls()).toEqual([SAVE_8, USE])
          })

          test.each([
            ['once found in use', true],
            ['still unknown', false],
          ])('is a first time in the next game, %s', async (_name, isFound) => {
            await reject(EIGHT)

            if (isFound) {
              await confirmSheet()
            }

            await openChampSelectTab('picks')
            await emit(LcuPaths.champSelect.session, createChampSelectSession({ gameId: 2 }))
            transport.setState(CURRENT, SEVEN)
            replies.set(CURRENT, 404)
            await openChampSelectTab('runes')
            await pressRadio('Eight')
            await click('Recommender')

            const sent = readCalls()

            await confirmSheet()
            expect(readCalls()).toEqual([...sent, ...SENT])
          })

          test('is still in doubt after another one was rejected too', async () => {
            await reject(SEVEN)
            await closeSheet()
            await pressRadio('Seven')
            await click('Recommender')
            replies.set(USE, 500)
            await confirmSheet()
            await closeSheet()
            replies.clear()
            await pressRadio('Eight')
            await click('Recommender')
            replies.set(CURRENT, 404)

            const sent = readCalls()

            await confirmSheet()
            expect(readCalls()).toEqual(sent)
          })
        })

        describe('told of the page in use while the target is checked', () => {
          const SESSION = LcuPaths.champSelect.session

          async function start(isRetry: boolean, current: object = SEVEN): Promise<void> {
            await openList(listEight)
            await click('Recommender')

            if (isRetry) {
              replies.set(USE, 500)
              await confirmSheet()
              replies.clear()
              transport.setState(CURRENT, current)
              calls = []
            }
          }

          describe.each([
            ['the first time', false, 2],
            ['tried again', true, 3],
          ])('before it is made current, %s', (_name, isRetry, check) => {
            test.each([
              ['another one, stops', { ...SEVEN, id: 9 }, [SAVE_8]],
              ['the picked one, is not made current twice', EIGHT, [SAVE_8, SPELLS]],
              ['the same one, goes on', SEVEN, SENT],
              ['nothing, goes on', null, SENT],
            ])('%s', async (_told, current, sent) => {
              await start(isRetry)

              const release = holdNextRead(SESSION, check)

              await confirmSheet()
              expect(readCalls()).toEqual([SAVE_8])
              await tellCurrentPage(current)
              await release()
              await settleReads()
              expect(readCalls()).toEqual(sent)
              expect(findSheetButton('Confirm') === undefined).toBe(sent.includes(SPELLS))
            })
          })

          describe.each([
            { before: [SAVE_8, USE], check: 3, isRetry: false, name: 'just made current' },
            { before: [SAVE_8, USE], check: 4, isRetry: true, name: 'tried again and made current' },
            { before: [SAVE_8], check: 4, isRetry: true, name: 'tried again and found in use' },
          ])('before its spells, $name', ({ before, check, isRetry, name }) => {
            test.each([
              ['another one, stops and can go on', SEVEN, false],
              ['the picked one, goes on', EIGHT, true],
              ['nothing, goes on', null, true],
            ])('%s', async (_told, current, goesOn) => {
              await start(isRetry, name.endsWith('in use') ? EIGHT : SEVEN)

              const release = holdNextRead(SESSION, check)

              await confirmSheet()
              expect(readCalls()).toEqual(before)
              await tellCurrentPage(current)
              await release()
              await settleReads()
              expect(readCalls()).toEqual(goesOn ? [...before, SPELLS] : before)
              expect(findSheetButton('Confirm') === undefined).toBe(goesOn)

              if (!goesOn) {
                expect(document.body.textContent).toContain('Something went wrong.')
                expect(readCurrentPageId()).toBe(7)
                await confirmSheet()
                expect(readCalls()).toEqual([...before, ...SENT])
              }
            })
          })

          test('its spells wait for no read, whatever was in use before', async () => {
            await start(false)

            const release = holdNextRead(CURRENT)

            await confirmSheet()
            expect(readCalls()).toEqual(SENT)
            await release()
            await settleReads()
            expect(readCalls()).toEqual(SENT)
          })
        })

        test('a first read that failed cannot be confirmed while it is tried again', async () => {
          replies.set(CURRENT, 404)
          await openList(listEight)
          await settleReads()
          replies.clear()

          const release = holdNextRead(CURRENT)

          expect(document.querySelector('[role="status"]')?.textContent).toBe('')
          await click('Retry')
          expect(findButton('Retry')?.disabled).toBe(true)
          expect(document.querySelector('[role="status"]')?.textContent).toBe('Loading...')
          expect(readAlerts()).toEqual([])
          await release()
          expect(document.querySelector('[role="status"]')?.textContent).toBe('')
          expect(findButton('Confirm')?.disabled).toBe(false)
          expect(readCalls()).toEqual([])
        })
      })

      test('a page no longer editable is not saved again, but can be used', async () => {
        await openList()
        replies.set(SAVE_8, 403)
        transport.setState(LcuPaths.perks.pages, [SEVEN, { ...EIGHT, isEditable: false }])
        await confirmSheet()
        await settle(500)
        expect(findSheetButton('Confirm')).toBeUndefined()
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(findButton('Edit Eight')).toBeUndefined()
        await click('Confirm')
        expect(readCalls()).toEqual([SAVE_8, USE])
      })

      test('told by the client, only a page changes which one it is', async () => {
        await render(() => {
          useLcuObserverSync(perksCurrentPageDescriptor, useSharedLCUTransport())

          return null
        })

        await emit(CURRENT, SEVEN)
        await emit(CURRENT, FAILURE, 500)
        await emit(CURRENT, FAILURE)
        await emit(CURRENT, FAILURE, 404)
        await emit(CURRENT, null)
        expect(readCurrentPageId()).toBe(7)
        await emit(CURRENT, EIGHT)
        expect(readCurrentPageId()).toBe(8)
      })
    })

    test('saved but not made current, is not saved again to try, and two taps try once', async () => {
      await editEight(SEVEN)
      replies.set(USE, 500)
      await confirmSheet()
      await settle(500)
      expect(findSheetButton('Confirm')).toBeUndefined()
      expect(document.body.textContent).toContain('Something went wrong.')
      replies.clear()

      const button = findButton('Confirm')

      button?.click()
      button?.click()
      flush()
      await settle()
      expect(readCalls()).toEqual([SAVE_8, USE, USE])
      expect(readUsedPages(USE)).toEqual([8, 8])
    })

    test('two taps in the same instant save it once', async () => {
      await editEight(SEVEN)

      const button = findSheetButton('Confirm')

      button?.click()
      button?.click()
      flush()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE])
    })

    test('nor does the recommender, closed as it writes', async () => {
      await editEight(EIGHT)
      await closeSheet()
      await click('Recommender')

      const release = hold(SAVE_8)

      await confirmSheet()
      await closeSheet()
      await pressRadio('Seven')
      await click('Confirm')
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE])
      expect(readUsedPages(USE)).toEqual([7])
      expect(readPickedRadios()).toEqual(['Seven'])
      expect(document.body.textContent).not.toContain('Something went wrong.')
    })
  })

  const ALL = [SAVE, USE, SPELLS]

  describe.each([
    ['its pages', LcuPaths.perks.pages],
    ['the game', LcuPaths.gameflow.session],
    ['champ select', LcuPaths.champSelect.session],
  ])('while the client is asked for %s', (_name, path) => {
    test.each([
      ['another champion comes', createChampSelectSession({ championId: 22 }), []],
      ['another game starts', createChampSelectSession({ gameId: 2 }), []],
      ['nothing changes', createChampSelectSession(), ALL],
    ])('%s', async (_change, session, sent) => {
      await openPanel(450, { id: 450, suppressed: false })
      await click('Recommender')

      const release = hold(`GET ${path}`)

      await confirmSheet()
      expect(calls).toEqual([])
      await emit(LcuPaths.champSelect.session, session)
      await release()

      expect(readCalls()).toEqual(sent)
    })
  })

  test('a second tap after the client moved on, with no event here, writes no more than the first', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    transport.setState(LcuPaths.champSelect.session, createChampSelectSession({ championId: 22 }))
    await confirmSheet()
    await confirmSheet()

    expect(calls).toEqual([])
  })

  test("the game's own data failing stops nothing", async () => {
    await openPanel(450, null)
    await click('Recommender')
    await confirmSheet()
    expect(readCalls()).toEqual(ALL)
  })

  test('nor does it failing once open', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    replies.set(LcuPaths.gameflow.session, 500)
    await confirmSheet()
    expect(readCalls()).toEqual(ALL)
  })

  test('says so when the page went through and its spells did not', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    replies.set(SPELLS, 500)
    await confirmSheet()

    expect(readCalls()).toEqual(ALL)
    expect(document.body.textContent).toContain('Something went wrong.')
  })

  test('sets no spells when the page could not be made current, nor for a champion that came meanwhile', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    replies.set(USE, 500)
    await confirmSheet()
    expect(readCalls()).toEqual([SAVE, USE])

    // It still has the other one
    transport.setState(LcuPaths.perks.currentPage, PRESET)
    replies.clear()

    const release = hold(USE)

    await confirmSheet()
    await emit(LcuPaths.champSelect.session, createChampSelectSession({ championId: 22 }))
    await release()
    expect(readCalls()).toEqual([SAVE, USE, SAVE, USE])
  })
})

describe('what was asked for in one lobby is not done in another', () => {
  const PARTY = { partyId: 'A' }
  const FRIENDS = [
    { availability: 'chat', gameName: 'Braum', gameTag: 'LAN', id: 'braum@pvp', puuid: 'braum', summonerId: 2 },
    { availability: 'chat', gameName: 'Caitlyn', gameTag: 'LAN', id: 'caitlyn@pvp', puuid: 'caitlyn', summonerId: 3 },
  ]
  const LEAVE = `DELETE ${LcuPaths.lobby.lobby}`
  const INVITE = `POST ${LcuPaths.lobby.invitations}`

  test('a leave asked in one lobby', async () => {
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Leave lobby')
    await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(), partyId: 'B' })
    await settle(300)
    expect(findButton('Leave')).toBeUndefined()

    // Neither when the client moved on without the event being here yet
    await click('Leave lobby')
    transport.setState(LcuPaths.lobby.lobby, { ...createCustomLobby(), partyId: 'C' })
    await click('Leave')
    expect(calls).toEqual([])
  })

  test.each([
    ['another lobby', { ...createCustomLobby(), partyId: 'B' }, []],
    ["another account's", { ...createCustomLobby({ me: { summonerId: 10 } }), ...PARTY }, []],
    ['the same lobby', { ...createCustomLobby(), ...PARTY }, [LEAVE]],
  ])('a leave, with %s heard of while the client answers', async (_name, lobby, sent) => {
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Leave lobby')

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    await click('Leave')
    expect(calls).toEqual([])
    await emit(LcuPaths.lobby.lobby, lobby)
    await release()

    expect(readCalls()).toEqual(sent)
  })

  test('a leave in the same lobby goes through', async () => {
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Leave lobby')
    await emit(LcuPaths.lobby.lobby, { ...createCustomLobby({ bots: [] }), ...PARTY })
    await click('Leave')
    expect(readCalls()).toEqual([LEAVE])
  })

  test('nor is it stopped by another queue in the same party', async () => {
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Leave lobby')
    transport.setState(LcuPaths.lobby.lobby, { ...createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }), ...PARTY })
    await click('Leave')
    expect(readCalls()).toEqual([LEAVE])
  })

  async function openInvites(lobby: object): Promise<void> {
    transport.setState(LcuPaths.social.friends, FRIENDS)
    transport.setState(LcuPaths.lobby.invitations, [{ invitationId: '1', state: 'Pending', toSummonerId: 3 }])
    await openLobby(lobby)
    await click('Invite Player')
  }

  test('invites who was picked, and leaves out who already has an invitation', async () => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    expect(findDialogFriend('Caitlyn')).toBeUndefined()
    await pickDialogFriend('Braum')
    await click('Send invites')

    expect(calls).toEqual([{ body: [{ toSummonerId: 2 }], path: INVITE }])
  })

  test('keeps folded folders and the focused friend through a presence refresh', async () => {
    const friends = FRIENDS.map((friend) => {
      return { ...friend, groupId: friend.summonerId === 2 ? 'Team' : 'Others' }
    })

    transport.setState(LcuPaths.social.friends, friends)
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Invite Player')
    await click('Others')

    const braum = findDialogFriend('Braum')

    braum?.focus()
    expect(document.activeElement).toBe(braum)
    await emit(
      LcuPaths.social.friends,
      friends.map((friend) => {
        return { ...friend, availability: 'away' }
      }),
    )

    expect(findButton('Others')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(braum)
    expect(findDialogFriend('Braum')).toBe(braum)
  })

  test.each([
    ['they came in', { members: [{ ...FRIEND, summonerId: 2 }] }],
    ['the client took the permission away', { me: { allowedInviteOthers: false } }],
  ])('has no one to send it to once %s', async (_name, change) => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    await pickDialogFriend('Braum')
    await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(change), ...PARTY })

    expect(findButton('Send invites')?.disabled).toBe(true)
  })

  test.each([
    ['another lobby', { partyId: 'B' }, {}],
    ['a lobby that is full', PARTY, { isLobbyFull: true }],
  ])('sends nothing into %s the phone has not heard of yet', async (_name, party, gameConfig) => {
    const lobby = createCustomLobby()

    await openInvites({ ...lobby, ...PARTY })
    await pickDialogFriend('Braum')
    transport.setState(LcuPaths.lobby.lobby, { ...lobby, ...party, gameConfig: { ...lobby.gameConfig, ...gameConfig } })
    await click('Send invites')

    expect(calls).toEqual([])
  })

  describe.each([
    ['the search', LcuPaths.matchmaking.search],
    ['who was invited', LcuPaths.lobby.invitations],
    ['the lobby', LcuPaths.lobby.lobby],
  ])('an invitation held while the client is asked for %s', (_name, path) => {
    test.each([
      ['is not sent into another lobby', { partyId: 'B' }, 0],
      ['is sent in the same one', PARTY, 1],
    ])('%s', async (_result, party, sent) => {
      await openInvites({ ...createCustomLobby(), ...PARTY })
      await pickDialogFriend('Braum')

      const release = hold(`GET ${path}`)

      await click('Send invites')
      expect(calls).toEqual([])
      await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(), ...party })
      await release()

      expect(calls).toHaveLength(sent)
    })
  })

  test('an invitation sees the lobby the client moved to while it was asked for the rest, without its event', async () => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    await pickDialogFriend('Braum')

    const release = hold(`GET ${LcuPaths.matchmaking.search}`)

    await click('Send invites')
    transport.setState(LcuPaths.lobby.lobby, { ...createCustomLobby(), partyId: 'B' })
    await release()

    expect(calls).toEqual([])
  })

  async function enterRiotId() {
    for (const [label, value] of [
      ['Game name', 'Ornn'],
      ['Tag line', 'LAN'],
    ] as const) {
      const input = [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input')].find((element) => {
        return [...(element.labels ?? [])].some(({ textContent }) => {
          return textContent?.includes(label)
        })
      })

      await typeIntoField(input, value)
    }
  }

  const original = { ...createCustomLobby(), ...PARTY }
  const replacement = { ...createCustomLobby(), partyId: 'B' }

  test.each([
    { change: 'another party', lobby: replacement },
    { change: 'another account', lobby: { ...createCustomLobby({ me: { summonerId: 10 } }), ...PARTY } },
    { change: 'the original party', lobby: original, sendBoth: true },
    { change: 'another party followed by a stale lobby read', lobby: replacement, stale: true },
    { change: 'another party during the second permission check', lobby: replacement, secondCheck: true, stale: true },
  ])('a mixed invitation finds $change', async ({ lobby, secondCheck, sendBoth, stale }) => {
    await openInvites(original)
    await pickDialogFriend('Braum')
    await enterRiotId()
    transport.setState(LcuPaths.summoner.summonersByName('Ornn#LAN'), { summonerId: 5 })

    const release = secondCheck ? holdNextRead(LcuPaths.matchmaking.search, 2) : hold(INVITE)
    const friend = { body: [{ toSummonerId: 2 }], path: INVITE }

    await click('Send invites')
    expect(calls).toEqual([friend])
    await emit(LcuPaths.lobby.lobby, lobby)

    if (stale) {
      transport.setState(LcuPaths.lobby.lobby, original)
    }

    await release()
    expect(calls).toEqual(sendBoth ? [friend, { body: [{ toSummonerId: 5 }], path: INVITE }] : [friend])
  })

  test.each([
    ['is sent by Riot ID', PARTY, 1],
    ['is not when the lobby changes while the client looks them up', { partyId: 'B' }, 0],
  ])('an invitation %s', async (_name, party, sent) => {
    await openInvites({ ...createCustomLobby(), ...PARTY })

    const lookup = LcuPaths.summoner.summonersByName('Ornn#LAN')

    transport.setState(lookup, { summonerId: 5 })

    interceptRequest(async (next, { body, method, path }): Promise<LcuResult> => {
      if (path === lookup) {
        transport.setState(LcuPaths.lobby.lobby, { ...createCustomLobby(), ...party })
      }

      return next(path, method, body)
    })

    await enterRiotId()
    await click('Send invites')
    expect(calls).toHaveLength(sent)
  })

  test('closes the invitations when the lobby changes', async () => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    await pickDialogFriend('Braum')
    await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(), partyId: 'B' })

    expect(useUiStore.getState().isLobbyInviteOverlayOpen).toBe(false)
  })

  describe("the chat's button", () => {
    const BRAUM = {
      group: '',
      iconId: 1,
      id: Puuid('braum@pvp'),
      name: 'Braum#LAN',
      status: 'online' as const,
      summonerId: SummonerId(2),
    }

    async function openChat(lobby: object): Promise<void> {
      transport.setState(LcuPaths.lobby.lobby, lobby)
      transport.setState(LcuPaths.lobby.invitations, [])

      await render(() => {
        return <ChatInviteButton friend={BRAUM} />
      })
    }

    test("isn't there without the client's permission, which the local member's own data says", async () => {
      await openChat(createCustomLobby({ me: { allowedInviteOthers: false } }))
      expect(findButton('Invite to lobby')).toBeUndefined()

      const lobby = createCustomLobby()

      await emit(LcuPaths.lobby.lobby, { ...lobby, localMember: { ...lobby.localMember, allowedInviteOthers: false } })
      expect(findButton('Invite to lobby')).toBeUndefined()

      await emit(LcuPaths.lobby.lobby, lobby)
      await click('Invite to lobby')
      expect(readCalls()).toEqual([INVITE])
    })

    test.each([
      ['another lobby', { partyId: 'B' }, 0],
      ['the same lobby', PARTY, 1],
    ])('with %s heard of while the client answers', async (_name, party, sent) => {
      await openChat({ ...createCustomLobby(), ...PARTY })

      const release = hold(`GET ${LcuPaths.matchmaking.search}`)

      await click('Invite to lobby')
      expect(calls).toEqual([])
      await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(), ...party })
      await release()

      expect(calls).toHaveLength(sent)
      expect(document.body.textContent?.includes('Failed to invite player.')).toBe(sent === 0)
    })

    test.each(['Pending', 'Requested', 'OnHold', 'Accepted', 'Joined'])(
      'has nothing to send while theirs is %s',
      async (state) => {
        await openChat({ ...createCustomLobby(), ...PARTY })
        expect(findButton('Invite to lobby')?.disabled).toBe(false)

        const invites = [{ invitationId: '1', state, toSummonerId: 2 }]

        // Not heard of here yet: it neither sends another nor says it did
        transport.setState(LcuPaths.lobby.invitations, invites)
        await click('Invite to lobby')
        expect(calls).toEqual([])
        expect(document.body.textContent).not.toContain('Braum')

        await emit(LcuPaths.lobby.invitations, invites)
        expect(findButton('Invite to lobby')).toBeUndefined()
      },
    )

    test.each(['Declined', 'Kicked'])('sends another when theirs is %s', async (state) => {
      await openChat({ ...createCustomLobby(), ...PARTY })
      await emit(LcuPaths.lobby.invitations, [{ invitationId: '1', state, toSummonerId: 2 }])
      await click('Invite to lobby')

      expect(readCalls()).toEqual([INVITE])
      expect(document.body.textContent).toContain('Braum')
    })

    test('sends nothing once the permission is gone', async () => {
      await openChat(createCustomLobby())
      transport.setState(LcuPaths.lobby.lobby, createCustomLobby({ me: { allowedInviteOthers: false } }))
      await click('Invite to lobby')

      expect(calls).toEqual([])
      expect(document.body.textContent).toContain('Failed to invite player.')
    })
  })
})

describe("the leader's search, after their ready", () => {
  const PUT_READY = `PUT ${READY}`
  const SWIFT = createSwiftLobby({ isLeader: true })
  const OTHERS_READY = [{ ...FRIEND, memberData: { isPlayerReady: 'true' } }]
  const PLAIN = { ...SWIFT.localMember, isLeader: false }
  const LEADER = { ...SWIFT, members: [SWIFT.localMember, ...OTHERS_READY], partyId: 'A' }

  test('goes once, however many taps', async () => {
    await openLobby(LEADER)

    const release = hold(PUT_READY)

    await click('Find match')
    expect(findButton('Find match')?.disabled).toBe(true)

    await release()
    expect(readCalls()).toEqual([PUT_READY, `POST ${SEARCH}`])
  })

  test.each([
    ['they are no longer the leader', { localMember: PLAIN, members: [PLAIN, ...OTHERS_READY] }],
    [
      'a restriction came',
      { canStartActivity: false, restrictions: [{ restrictionCode: 'QPInvalidChampionSelectionRestriction' }] },
    ],
    ['a member is no longer ready', { members: [SWIFT.localMember, FRIEND] }],
    ['it is another lobby', { partyId: 'B' }],
  ])("doesn't go when %s meanwhile", async (_name, change) => {
    await openLobby(LEADER)

    const release = hold(PUT_READY)

    await click('Find match')
    await emit(LcuPaths.lobby.lobby, { ...LEADER, ...change })
    await release()

    expect(readCalls()).toEqual([PUT_READY])
  })
})

describe("what the leader's search waits for", () => {
  const PUT_READY = `PUT ${READY}`
  const SWIFT = createSwiftLobby({ isLeader: true })
  const READY_FRIEND = { ...FRIEND, memberData: { isPlayerReady: 'true' } }
  const LEADER = { ...SWIFT, members: [SWIFT.localMember, READY_FRIEND], partyId: 'A' }
  const SEARCHING = { isCurrentlyInQueue: true, searchState: 'Searching' }
  const PENALTY = { errors: [{ errorType: 'QUEUE_DODGER', penaltyTimeRemaining: 90 }], searchState: 'Canceled' }

  describe.each([
    ['their ready', PUT_READY],
    ['the search', `GET ${LcuPaths.matchmaking.search}`],
    ['the lobby', `GET ${LcuPaths.lobby.lobby}`],
  ])('%s', (_name, path) => {
    test.each<[string, [string, unknown][], number]>([
      ['nothing happens', [], 1],
      ['the client says the same again', [[LcuPaths.lobby.lobby, LEADER]], 1],
      ['a penalty comes', [[LcuPaths.matchmaking.search, PENALTY]], 0],
      ['a search starts', [[LcuPaths.matchmaking.search, SEARCHING]], 0],
      [
        'a search starts and is called off',
        [
          [LcuPaths.matchmaking.search, SEARCHING],
          [LcuPaths.matchmaking.search, { searchState: 'Canceled' }],
        ],
        0,
      ],
      ['it is another lobby', [[LcuPaths.lobby.lobby, { ...LEADER, partyId: 'B' }]], 0],
      ['a member is no longer ready', [[LcuPaths.lobby.lobby, { ...LEADER, members: [SWIFT.localMember, FRIEND] }]], 0],
    ])('and meanwhile %s', async (_change, events, sent) => {
      await openLobby(LEADER)

      const release = hold(path)

      await click('Find match')

      for (const [eventPath, content] of events) {
        await emit(eventPath, content)
      }

      await release()
      await settle()
      expect(readCalls()).toEqual(sent === 1 ? [PUT_READY, `POST ${SEARCH}`] : [PUT_READY])
    })
  })

  test('another action that ends first gives no second search', async () => {
    await openLobby(LEADER)

    const release = hold(PUT_READY)

    await click('Find match')

    const partySwitch = document.querySelector<HTMLElement>('[role="switch"]')

    expect(partySwitch).not.toBeNull()
    partySwitch?.click()
    flush()
    await settle()
    expect(readCalls()).toEqual([PUT_READY, `PUT ${LcuPaths.lobby.partyType}`])
    expect(findButton('Find match')?.disabled).toBe(true)

    await release()
    expect(readCalls()).toEqual([PUT_READY, `PUT ${LcuPaths.lobby.partyType}`, `POST ${SEARCH}`])
    expect(findButton('Find match')?.disabled).toBe(false)
  })
})

describe('a rejection that comes late', () => {
  test("of leaving one match's end isn't there at the next one's", async () => {
    replies.set(`POST ${LcuPaths.endOfGame.dismissStats}`, 500)
    await openLobby(createLobby({}), 'EndOfGame')

    const release = hold(`POST ${LcuPaths.endOfGame.dismissStats}`)

    await click('Back')
    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await release()
    await emit(LcuPaths.gameflow.phase, 'EndOfGame')

    expect(readAlerts()).toEqual([])
    expect(findButton('Back')?.disabled).toBe(false)
  })

  test('of quitting a queue that already ended says nothing', async () => {
    await openLobby(createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }), 'Matchmaking')
    replies.set(`DELETE ${SEARCH}`, 500)

    const release = hold(`DELETE ${SEARCH}`)

    await click('Quit')
    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await emit(LcuPaths.matchmaking.search, null, 404)
    await release()

    expect(readAlerts()).toEqual([])
  })

  test("of a ready that came from the PC doesn't come back when it is taken back", async () => {
    replies.set(`PUT ${READY}`, 500)
    await openLobby(createSwiftLobby({}))
    await click('Ready')
    expect(readAlerts()).toHaveLength(1)

    await emit(LcuPaths.lobby.lobby, createSwiftLobby({ memberData: { isPlayerReady: 'true' } }))
    expect(readAlerts()).toEqual([])
    await emit(LcuPaths.lobby.lobby, createSwiftLobby({}))
    expect(readAlerts()).toEqual([])
  })

  test('of a ready in a queue that is no longer Swift Play says nothing', async () => {
    replies.set(`PUT ${READY}`, 500)
    await openLobby(createSwiftLobby({}))

    const release = hold(`PUT ${READY}`)

    await click('Ready')
    await emit(LcuPaths.lobby.lobby, createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }))
    await release()

    expect(readAlerts()).toEqual([])
  })

  test.each([
    ['party', 'B', 9, 480],
    ['account', 'A', 10, 480],
    ['queue', 'A', 9, 481],
  ] as const)('Quit leaves a replacement Swift Play %s ready', async (_change, partyId, summonerId, queueId) => {
    const memberData = { isPlayerReady: 'true' }
    const next = createSwiftLobby({ memberData, summonerId })

    await openLobby({ ...createSwiftLobby({ memberData }), partyId: 'A' }, 'Matchmaking')
    const release = hold(`DELETE ${SEARCH}`)

    await click('Quit')
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`])
    await emit(LcuPaths.lobby.lobby, { ...next, gameConfig: { ...next.gameConfig, queueId }, partyId })
    await release()
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`])
  })

  test('Quit does not cancel readiness first given while leaving the queue', async () => {
    await openLobby({ ...createSwiftLobby({}), partyId: 'A' }, 'Matchmaking')
    const release = hold(`DELETE ${SEARCH}`)

    await click('Quit')
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`])
    await emit(LcuPaths.lobby.lobby, { ...createSwiftLobby({ memberData: { isPlayerReady: 'true' } }), partyId: 'A' })
    await release()

    expect(readCalls()).toEqual([`DELETE ${SEARCH}`])
  })

  test('Quit ignores a stale answer for the original queue after a queue change', async () => {
    const original = { ...createSwiftLobby({ memberData: { isPlayerReady: 'true' } }), partyId: 'A' }

    await openLobby(original, 'Matchmaking')
    const release = hold(`DELETE ${SEARCH}`)

    await click('Quit')
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`])
    await emit(LcuPaths.lobby.lobby, { ...original, gameConfig: { ...original.gameConfig, queueId: 481 } })
    await emit(LcuPaths.lobby.lobby, original)
    await release()
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`])
  })

  test('Swift Play takes the ready back only once out of the queue', async () => {
    const lobby = createSwiftLobby({ memberData: { isPlayerReady: 'true' } })

    await openLobby(lobby, 'Matchmaking')
    replies.set(`DELETE ${SEARCH}`, 500)
    await click('Quit')
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`])
    expect(readAlerts()).toEqual(['Failed to leave the queue.'])

    replies.clear()

    const release = hold(`DELETE ${SEARCH}`)

    await click('Quit')
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`, `DELETE ${SEARCH}`])
    await release()
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`, `DELETE ${SEARCH}`, `PUT ${READY}`])
  })
})

describe("Swift Play's options", () => {
  const RIFT_RUNES = '/lol-perks/v1/recommended-pages/champion/103/position/MIDDLE/map/11'
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`

  const LOBBY = { ...createSwiftLobby({}), partyId: 'A' }

  async function openRecommender(): Promise<void> {
    transport.setState(RIFT_RUNES, [
      {
        keystone: { id: 8010, recommendationDescriptor: 'Conqueror' },
        perks: [{ id: 8010 }],
        primaryPerkStyleId: 8000,
        secondaryPerkStyleId: 8400,
        summonerSpellIds: [4, 14],
      },
    ])

    transport.setState(LcuPaths.perks.pages, [
      {
        id: 7,
        isActive: true,
        isEditable: true,
        name: 'Mine',
        order: 0,
        primaryStyleId: 8000,
        selectedPerkIds: [8010],
        subStyleId: 8400,
      },
    ])

    transport.setState(LcuPaths.lobby.lobby, LOBBY)
    await openQuickPlayPicker('rune')
    await openPageRecommender()
  }

  test('take the recommended page', async () => {
    await openRecommender()
    await clickInSheet('Confirm')
    expect(readCalls()).toEqual([SLOTS])
  })

  const CHANGES: [string, object][] = [
    ['the lobby', { ...LOBBY, partyId: 'B' }],
    ['the queue', { ...createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }), partyId: 'A' }],
    ['the option', { ...createSwiftLobby({ playerSlots: [{ championId: 22, positionPreference: 'BOTTOM' }] }), partyId: 'A' }],
  ]

  test.each(CHANGES)('take nothing when %s changed with no event here, and close the sheet for it', async (name, lobby) => {
    await openRecommender()
    transport.setState(LcuPaths.lobby.lobby, lobby)
    await clickInSheet('Confirm')
    await settle(300)

    expect(calls).toEqual([])
    expect(findSheetButton('Confirm')).toBeUndefined()
    // A queue without options has no screen for them
    expect(readAlerts()).toEqual(name === 'the queue' ? [] : ["Couldn't save your pick."])
    expect(document.querySelector('main')?.textContent === '/connected/lobby').toBe(name === 'the queue')
  })

  test.each(CHANGES)('the sheet closes as %s changes', async (_name, lobby) => {
    await openRecommender()
    await emit(LcuPaths.lobby.lobby, lobby)
    await settle(300)

    expect(findSheetButton('Confirm')).toBeUndefined()
  })

  const CHANGES_WITH_NONE: [string, object][] = [...CHANGES, ['nothing', LOBBY]]

  test.each(CHANGES_WITH_NONE)('with %s changed while the client answers', async (name, lobby) => {
    await openRecommender()

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    await clickInSheet('Confirm')
    await emit(LcuPaths.lobby.lobby, lobby)
    await release()

    expect(readCalls()).toEqual(name === 'nothing' ? [SLOTS] : [])
  })

  test('take it in the new lobby once the sheet is opened again', async () => {
    await openRecommender()
    await emit(LcuPaths.lobby.lobby, { ...LOBBY, partyId: 'B' })
    await settle(300)
    // The page was picked in the other one
    expect(findButton('Recommender')).toBeUndefined()
    await openPageRecommender()
    await clickInSheet('Confirm')

    expect(readCalls()).toEqual([SLOTS])
  })

  test.each([
    ['another lobby', { ...LOBBY, partyId: 'B' }, []],
    ['another queue', { ...LOBBY, gameConfig: { ...LOBBY.gameConfig, queueId: 485 } }, []],
    ['the same one', LOBBY, [SLOTS]],
  ])('a pick is gone in %s, so a second tap does not send it there', async (_name, lobby, sent) => {
    transport.setState(LcuPaths.assetServing.summonerSpells, [
      { gameModes: ['SWIFTPLAY'], iconPath: '', id: 4, name: 'Flash', summonerLevel: 1 },
      { gameModes: ['SWIFTPLAY'], iconPath: '', id: 14, name: 'Ignite', summonerLevel: 1 },
      { gameModes: ['SWIFTPLAY'], iconPath: '', id: 3, name: 'Exhaust', summonerLevel: 1 },
    ])

    transport.setState(LcuPaths.lobby.lobby, LOBBY)
    await openQuickPlayPicker('spells')

    const exhaust = [...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed="false"]')].find((button) => {
      return button.textContent?.startsWith('Exhaust')
    })

    expect(exhaust).toBeDefined()
    exhaust?.click()
    flush()
    await settle()
    expect(exhaust?.getAttribute('aria-pressed')).toBe('true')
    transport.setState(LcuPaths.lobby.lobby, lobby)
    await click('Confirm')
    await settle(100)
    expect(readCalls()).toEqual(sent)

    if (sent.length === 0) {
      await click('Confirm')
      expect(calls).toEqual([])
    }
  })

  test('say in the sheet that the client did not take them, and can try again', async () => {
    await openRecommender()
    replies.set(SLOTS, 500)
    await clickInSheet('Confirm')
    expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe("Couldn't save your pick.")

    replies.clear()
    await clickInSheet('Confirm')
    expect(readCalls()).toEqual([SLOTS, SLOTS])
  })
})

describe("Swift Play's runes", () => {
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`
  const RUNES_OF_7 = [8010, 9111, 9104, 8014, 8446, 8451, 5005, 5008, 5001]
  const PAGE_7 = createPerkPage(7, RUNES_OF_7)
  const PAGE_8 = createPerkPage(8, [8021, 9111])
  const EDITED = createPerkPage(7, [8005, 9111])
  const OWN = JSON.stringify({ perkIds: [8021], perkStyle: 8000, perkSubStyle: 8400 })

  describe.each<[string, object[]]>([
    ['deleted', [PAGE_8]],
    ['with other runes', [EDITED, PAGE_8]],
  ])('a picked page %s from the PC', (_name, pages) => {
    test('stops being picked at once, and another one has to be', async () => {
      await openQuickPlayRunes('', [PAGE_7, PAGE_8])
      await pressOption('Page 7')
      expect(isConfirmable()).toBe(true)

      await changePerkPages(pages, 'by its event')
      expect(readMainMarkedRadios()).toEqual([])
      expect(isConfirmable()).toBe(false)

      await pressOption('Page 8')
      await click('Confirm')
      expect(readSentSlotPerks()).toEqual([PAGE_8.selectedPerkIds])
      expect(readScreen()).toBe('/connected/lobby')
    })

    test('is not sent when only asking again tells, nor on more taps', async () => {
      await openQuickPlayRunes('', [PAGE_7, PAGE_8])
      await pressOption('Page 7')
      await changePerkPages(pages, 'when asked again')
      await click('Confirm')
      await settle(100)
      expect(calls).toEqual([])
      expect(readAlerts()).toEqual(["Couldn't save your pick."])
      expect(readMainMarkedRadios()).toEqual([])
      expect(isConfirmable()).toBe(false)

      await pressOption('Page 8')
      await click('Confirm')
      expect(readSentSlotPerks()).toEqual([PAGE_8.selectedPerkIds])
      expect(readAlerts()).toEqual([])
    })

    test.each([LcuPaths.perks.pages, LcuPaths.matchmaking.search, LcuPaths.lobby.lobby])(
      'is not sent when it changes while %s is waited for',
      async (path) => {
        await openQuickPlayRunes('', [PAGE_7, PAGE_8])
        await pressOption('Page 7')

        const release = hold(`GET ${path}`)

        await click('Confirm')
        await emit(LcuPaths.perks.pages, pages)
        await release()
        await settle(100)
        expect(calls).toEqual([])
        expect(readMainMarkedRadios()).toEqual([])
        expect(isConfirmable()).toBe(false)
      },
    )
  })

  test('a changed page can be picked again, with its new runes', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')
    await changePerkPages([EDITED], 'when asked again')
    await click('Confirm')
    await settle(100)
    expect(calls).toEqual([])
    await pressOption('Page 7')
    await click('Confirm')
    expect(readSentSlotPerks()).toEqual([EDITED.selectedPerkIds])
  })

  test('what else changes in the pages stops nothing', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    await click('Confirm')
    await emit(LcuPaths.perks.pages, [PAGE_8, { ...PAGE_7, isActive: false, name: 'Page 7b' }])
    await release()
    expect(readSentSlotPerks()).toEqual([RUNES_OF_7])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test('pages the client does not tell now are not sent, and can be tried again', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')
    replies.set(LcuPaths.perks.pages, 500)
    await click('Confirm')
    expect(calls).toEqual([])
    expect(readAlerts()).toHaveLength(1)

    replies.clear()
    await click('Confirm')
    expect(readSentSlotPerks()).toEqual([RUNES_OF_7])
  })

  test('a failure told of the pages leaves them there, and none at all takes them away', async () => {
    await openQuickPlayRunes('', [PAGE_7, PAGE_8])
    await pressOption('Page 7')
    await emit(LcuPaths.perks.pages, { httpStatus: 500 }, 500)
    await emit(LcuPaths.perks.pages, { httpStatus: 500 })
    expect(readMainMarkedRadios()).toEqual(['Page 7'])
    await emit(LcuPaths.perks.pages, [])
    expect(document.querySelectorAll('main input[type="radio"]')).toHaveLength(0)
  })

  test.each([[[]], [[0]], [[-3]]])('without a keystone (%j) are nothing to confirm, but can be edited', async (perkIds) => {
    const empty = createPerkPage(7, perkIds)

    // The option has the same ones, first as the page's, then as no page's
    await openQuickPlayRunes(JSON.stringify({ perkIds, perkStyle: 8000, perkSubStyle: 8400 }), [empty, PAGE_8])
    expect(isConfirmable()).toBe(false)
    expect(findButton('Edit Page 7')).toBeDefined()

    await emit(LcuPaths.perks.pages, [PAGE_8])
    expect(readMainMarkedRadios()).toEqual([])
    expect(isConfirmable()).toBe(false)

    await emit(LcuPaths.perks.pages, [empty, PAGE_8])
    await pressOption('Page 8')
    expect(isConfirmable()).toBe(true)
    await pressOption('Page 7')
    expect(isConfirmable()).toBe(false)
    expect(calls).toEqual([])
  })

  test('there is nothing to confirm without pages', async () => {
    await openQuickPlayRunes('', [])
    expect(isConfirmable()).toBe(false)
  })

  test("the option's own, without pages, can stay", async () => {
    await openQuickPlayRunes(OWN, [])
    expect(readMainMarkedRadios()).toHaveLength(1)
    await click('Confirm')
    expect(calls).toEqual([])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test("the option's own, picked again, are the page the PC makes of them", async () => {
    await openQuickPlayRunes(OWN, [PAGE_7])

    const [own] = readMainMarkedRadios()

    await pressOption('Page 7')
    await pressOption(own ?? '')
    expect(readMainMarkedRadios()).toEqual([own])

    await emit(LcuPaths.perks.pages, [PAGE_7, createPerkPage(8, [8021])])
    expect(readMainMarkedRadios()).toEqual(['Page 8'])
    await click('Confirm')
    expect(calls).toEqual([])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test.each(HOW)('another champion without runes, heard of %s, waits for a new pick', async (how) => {
    await openQuickPlayRunes(OWN, [PAGE_7])
    await pressOption('Page 7')
    await changeFromPc(createQuickPlayOption('', 99), how)

    if (how === 'when asked again') {
      await click('Confirm')
      await settle(100)
    }

    expect(isConfirmable()).toBe(false)
    // A tap on it does nothing
    findButton('Confirm')?.click()
    await settle(100)
    expect(calls).toEqual([])
    expect(readScreen()).not.toBe('/connected/lobby')

    await pressOption('Page 7')
    await click('Confirm')

    expect(calls).toEqual([
      {
        body: [expect.objectContaining({ championId: 99, perks: expect.stringContaining('8010') }), expect.anything()],
        path: SLOTS,
      },
    ])

    expect(readScreen()).toBe('/connected/lobby')
  })

  describe('edited here', () => {
    const SAVE = `PUT ${LcuPaths.perks.page(7)}`

    async function openEditor(perks: string): Promise<void> {
      transport.setState(LcuPaths.perks.styles, STYLES)
      await openQuickPlayRunes(perks, [PAGE_7, PAGE_8])
    }

    const EDITED_RUNES = [...RUNES_OF_7.slice(0, -1), 5011]
    const KEPT = createPerkPage(7, EDITED_RUNES)
    const OWN_PAGE = JSON.stringify({ perkIds: RUNES_OF_7, perkStyle: 8000, perkSubStyle: 8400 })

    // Page 7 with another shard, not saved yet
    async function editShard(perks: string = OWN): Promise<void> {
      await openEditor(perks)

      if (perks === OWN) {
        await pressOption('Page 7')
      }

      await click('Edit Page 7')
      findInSheet('5011')?.click()
      flush()
      await settle()
    }

    function keepPage(): void {
      keepPage7Saves((page) => {
        return [page, PAGE_8]
      })
    }

    test.each([
      ["the option's own page", OWN_PAGE],
      ['another one', OWN],
    ])('%s goes on the option once saved', async (_name, perks) => {
      await editShard(perks)
      keepPage()
      await clickInSheet('Confirm')
      await settle(500)

      expect(
        calls.map(({ path }) => {
          return path
        }),
      ).toEqual([SAVE, SLOTS])

      expect(calls[0]?.body).toEqual(KEPT)
      expect(readSlotPerkIds(calls[1]?.body)).toEqual(EDITED_RUNES)
      expect(findSheetButton('Confirm')).toBeUndefined()
      expect(readAlerts()).toEqual([])
      expect(readMainMarkedRadios()).toEqual(['Page 7'])
    })

    test.each<[string, object[]]>([
      ['changed', [EDITED, PAGE_8]],
      ['deleted', [PAGE_8]],
      ['made read-only', [{ ...PAGE_7, isEditable: false }, PAGE_8]],
    ])('is not written over a page %s from the PC with the sheet open', async (_name, pages) => {
      for (const how of HOW) {
        await editShard()
        await changePerkPages(pages, how)
        await clickInSheet('Confirm')
        await settle(500)
        expect(calls).toEqual([])
        expectListWithError()
        expect(readMainMarkedRadios()).toEqual([])
        expect(isConfirmable()).toBe(false)
        dispose?.()
        dispose = null
        flush()
        document.body.replaceChildren()
      }
    })

    test.each([true, false])(
      'saved, but with the pages not told again, only sends the option on the next try (event: %s)',
      async (isTold) => {
        await editShard()

        let isUnread = false

        interceptRequest(async (next, { body, method, path }) => {
          const answer = await next(path, method, body)

          if (path === LcuPaths.perks.page(7)) {
            isUnread = true

            if (isTold) {
              transport.emitUpdate(LcuPaths.perks.pages, [body, PAGE_8])
            } else {
              transport.setState(LcuPaths.perks.pages, [body, PAGE_8])
            }
          }

          return isUnread && path === LcuPaths.perks.pages ? { content: { httpStatus: 500 }, status: 500 } : answer
        })

        await clickInSheet('Confirm')
        await settle(500)
        expect(readCalls()).toEqual([SAVE])
        expectListWithError()
        expect(document.querySelectorAll('main input[type="radio"]').length).toBeGreaterThan(1)

        isUnread = false

        if (!isTold) {
          // From the list it had: the client's own comes with it
          await pressOption('Page 7')
          await click('Confirm')
          await settle(100)
          expect(readCalls()).toEqual([SAVE])
          await pressOption('Page 7')
        }

        await click('Confirm')
        await settle(100)
        expect(readCalls()).toEqual([SAVE, SLOTS])
        expect(calls[1]?.body).toEqual([expect.objectContaining({ perks: expect.stringContaining('5011') }), expect.anything()])
      },
    )

    test('changed from the PC once saved, is not saved again nor put on the option without picking it again', async () => {
      await editShard()
      keepPage()

      // Reads of the search: the one before the page is saved, then the one before the option is
      const count = reads.get(LcuPaths.matchmaking.search) ?? 0
      const release = hold(`GET ${LcuPaths.matchmaking.search} #${count + 2}`)

      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE])
      await emit(LcuPaths.perks.pages, [EDITED, PAGE_8])
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE])
      expectListWithError()
      expect(readMainMarkedRadios()).toEqual([])
      expect(isConfirmable()).toBe(false)

      await pressOption('Page 7')
      await click('Confirm')
      expect(readCalls()).toEqual([SAVE, SLOTS])
      expect(calls[1]?.body).toEqual([expect.objectContaining({ perks: expect.stringContaining('8005') }), expect.anything()])
    })

    test('changed and changed back from the PC once saved, is a change all the same', async () => {
      await editShard()
      keepPage()

      const count = reads.get(LcuPaths.matchmaking.search) ?? 0
      const release = hold(`GET ${LcuPaths.matchmaking.search} #${count + 2}`)

      await clickInSheet('Confirm')
      await settle(100)
      await emit(LcuPaths.perks.pages, [PAGE_7, PAGE_8])
      await emit(LcuPaths.perks.pages, [KEPT, PAGE_8])
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE])
      expectListWithError()
      expect(readMainMarkedRadios()).toEqual([])
      expect(isConfirmable()).toBe(false)
    })

    test('renamed from the PC with the sheet open, keeps its new name', async () => {
      await editShard()
      keepPage()
      await emit(LcuPaths.perks.pages, [{ ...PAGE_7, name: 'Page 7b' }, PAGE_8])
      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      expect(calls[0]?.body).toEqual({ ...KEPT, name: 'Page 7b' })
    })

    test('saved with no event of it before the answer, still goes on the option', async () => {
      await editShard()

      interceptRequest(async (next, { body, method, path }) => {
        const answer = await next(path, method, body)

        if (method === 'PUT' && path === LcuPaths.perks.page(7)) {
          transport.setState(LcuPaths.perks.pages, [body, PAGE_8])
        }

        return answer
      })

      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE, SLOTS])
    })

    test('saved, but not taken by the option, only sends the option on the next try', async () => {
      await editShard()
      keepPage()
      replies.set(SLOTS, 500)
      await clickInSheet('Confirm')
      await settle(500)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      expectListWithError()
      expect(readMainMarkedRadios()).toEqual(['Page 7'])

      replies.clear()
      await click('Confirm')
      expect(readCalls()).toEqual([SAVE, SLOTS, SLOTS])
      expect(readScreen()).toBe('/connected/lobby')
    })

    test('not taken by the client, stays in its sheet, which says so and can try again', async () => {
      await editShard()
      keepPage()
      replies.set(SAVE, 500)
      transport.setState(LcuPaths.perks.pages, [PAGE_7, PAGE_8])

      // What it rejects it doesn't keep
      interceptRequest(async (next, { body, method, path }) => {
        const answer = await next(path, method, body)

        if (answer.status === 500) {
          transport.setState(LcuPaths.perks.pages, [PAGE_7, PAGE_8])
        }

        return answer
      })

      await clickInSheet('Confirm')
      expect(readCalls()).toEqual([SAVE])
      expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe("Couldn't save your pick.")

      replies.clear()
      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE, SAVE, SLOTS])
      expect(calls[1]?.body).toEqual(KEPT)
    })

    test('two taps send each thing once, in the same instant and while it is on its way', async () => {
      await editShard()
      keepPage()

      const count = reads.get(LcuPaths.matchmaking.search) ?? 0
      const release = hold(`GET ${LcuPaths.matchmaking.search} #${count + 2}`)
      const confirm = findSheetButton('Confirm')

      confirm?.click()
      confirm?.click()
      flush()
      await settle(100)
      expect(readCalls()).toEqual([SAVE])

      // Its sheet stays, and says it's on its way, until the option has it too
      await settle(500)
      expect(findSheetButton('Confirm')?.disabled).toBe(true)
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      expect(findSheetButton('Confirm')).toBeUndefined()
    })

    // Full, so its editor can confirm it
    const FULL_8 = createPerkPage(8, RUNES_OF_7)

    // Where it's left waiting, and what had left by then
    const PAGES = `GET ${LcuPaths.perks.pages}`
    const STAGES: [string, () => string, string[]][] = [
      [
        'the pages are read',
        () => {
          return `${PAGES} #${countPathReads(LcuPaths.perks.pages) + 1}`
        },
        [],
      ],
      [
        'the search is read',
        () => {
          return `GET ${LcuPaths.matchmaking.search} #${countPathReads(LcuPaths.matchmaking.search) + 1}`
        },
        [],
      ],
      [
        'the lobby is read',
        () => {
          return `GET ${LcuPaths.lobby.lobby} #${countPathReads(LcuPaths.lobby.lobby) + 1}`
        },
        [],
      ],
      [
        'the page is saved',
        () => {
          return SAVE
        },
        [SAVE],
      ],
      [
        'the pages are read after the save',
        () => {
          return `${PAGES} #${countPathReads(LcuPaths.perks.pages) + 2}`
        },
        [SAVE],
      ],
      [
        'the pages are read for the option',
        () => {
          return `${PAGES} #${countPathReads(LcuPaths.perks.pages) + 3}`
        },
        [SAVE],
      ],
      [
        'the lobby is read for the option',
        () => {
          return `GET ${LcuPaths.lobby.lobby} #${countPathReads(LcuPaths.lobby.lobby) + 2}`
        },
        [SAVE],
      ],
      [
        'the option is saved',
        () => {
          return SLOTS
        },
        [SAVE, SLOTS],
      ],
    ]

    describe.each(STAGES)('left while %s', (_name, readHeld, sent) => {
      test.each([200, 500])('sends nothing else and leaves the next pick alone (%i)', async (status) => {
        await editShard()
        keepPage()

        const held = readHeld()
        const release = hold(held)

        if (held.startsWith('PUT')) {
          replies.set(held, status)
        }

        await clickInSheet('Confirm')
        await settle(100)
        expect(readCalls()).toEqual(sent)
        await closeSheet()
        await pressOption('Page 8')
        await release()
        await settle(500)
        expect(readCalls()).toEqual(sent)
        expect(readMainMarkedRadios()).toEqual(['Page 8'])
        expect(readAlerts()).toEqual([])
        expect(readScreen()).not.toBe('/connected/lobby')

        // And the next one goes, once
        replies.clear()
        await click('Confirm')
        await settle(100)
        expect(readCalls()).toEqual([...sent, SLOTS])
        expect(readSlotPerkIds(calls.at(-1)?.body)).toEqual(PAGE_8.selectedPerkIds)
        expect(readScreen()).toBe('/connected/lobby')
      })

      test('sends nothing else from the lobby, nor twice from the screen opened again', async () => {
        await editShard()
        keepPage()

        const release = hold(readHeld())

        await clickInSheet('Confirm')
        await settle(100)
        await goTo('/connected/lobby')
        expect(readScreen()).toBe('/connected/lobby')
        await goTo('/connected/quick-play?option=0&part=rune&slot=first')
        await editQuickPlayPageAgain('Page 7')
        // Not while the other is on its way
        findSheetButton('Confirm')?.click()
        findSheetButton('Confirm')?.click()
        await settle(100)
        expect(readCalls()).toEqual(sent)
        await release()
        await settle(500)
        expect(readCalls()).toEqual(sent)
        expect(findSheetButton('Confirm')).toBeDefined()
        expect(readAlerts()).toEqual([])
      })
    })

    test.each([200, 500])('left with the option on its way, leaves the next editor alone (%i)', async (status) => {
      await editShard()
      await emit(LcuPaths.perks.pages, [PAGE_7, FULL_8])

      keepPage7Saves((page) => {
        return [page, FULL_8]
      })

      replies.set(SLOTS, status)

      const release = hold(SLOTS)

      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      await closeSheet()
      await editQuickPlayPageAgain('Page 8')

      if (status === 200) {
        // The options as they were sent
        await emit(LcuPaths.lobby.lobby, { ...createSwiftLobby({ playerSlots: calls.at(-1)?.body }), partyId: 'A' })
      }

      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      expect(readAlerts()).toEqual([])
      expect(findInSheet('5011')?.getAttribute('aria-pressed')).toBe('true')
      expect(findSheetButton('Confirm')?.disabled).toBe(false)
    })

    test.each<[string, string, object[]]>([
      ['an old answer after its event', LcuPaths.perks.pages, []],
      ['its event after an old answer', LcuPaths.matchmaking.search, []],
    ])('a name the PC changes meanwhile is not taken back: %s', async (_name, path) => {
      await editShard()
      keepPage()

      const release = hold(`GET ${path} #${countPathReads(path) + 1}`)

      await clickInSheet('Confirm')
      await settle(100)
      await emit(LcuPaths.perks.pages, [{ ...PAGE_7, name: 'PC name' }, PAGE_8])
      await release()
      await settle(100)

      expect(
        calls.filter(({ body }) => {
          return JSON.stringify(body).includes('Page 7')
        }),
      ).toEqual([])

      if (calls.length === 0) {
        expect(document.querySelectorAll('[role="dialog"] [role="alert"]')).toHaveLength(1)
        await clickInSheet('Confirm')
        await settle(100)
      }

      expect(readCalls()).toEqual([SAVE, SLOTS])
      expect(calls[0]?.body).toEqual({ ...KEPT, name: 'PC name' })
    })

    test.each([
      ['before the page is saved', 1, []],
      ['before the option is', 2, [SAVE]],
    ])('a search started and stopped %s stops the rest', async (_name, read, sent) => {
      await editShard()
      keepPage()

      const count = reads.get(LcuPaths.lobby.lobby) ?? 0
      const release = hold(`GET ${LcuPaths.lobby.lobby} #${count + read}`)

      await clickInSheet('Confirm')
      await settle(100)
      await searchAndStop()
      await release()
      await settle(100)
      expect(readCalls()).toEqual(sent)
    })

    test('a search started and stopped while the page is being saved stops the option', async () => {
      await editShard()
      keepPage()

      const release = hold(SAVE)

      await clickInSheet('Confirm')
      await searchAndStop()
      await release()
      await settle(100)
      expect(readCalls()).toEqual([SAVE])
    })
  })

  describe.each([
    ['a search started and stopped', searchAndStop],
    ['another lobby and back', leaveAndReturnQuickPlay],
  ])('%s after the tap', (_name, change) => {
    test.each([LcuPaths.perks.pages, LcuPaths.matchmaking.search, LcuPaths.gameQueues.queues, LcuPaths.lobby.lobby])(
      'sends no page, while %s is waited for',
      async (path) => {
        // Asked for once, as the screen opens
        const releaseCatalog = path === LcuPaths.gameQueues.queues ? hold(`GET ${path}`) : undefined

        await openQuickPlayRunes('', [PAGE_7])
        await pressOption('Page 7')

        const release = releaseCatalog ?? hold(`GET ${path}`)

        await click('Confirm')
        await change()
        await release()
        await settle(100)
        expect(calls).toEqual([])
      },
    )

    test('sends no champion, while its last runes are waited for', async () => {
      transport.setState(LcuPaths.champions.queueChampionsMinimal(9, 480), [
        { id: 1, name: 'Annie', ownership: { owned: true } },
      ])

      transport.setState(LcuPaths.lobby.lobby, createQuickPlayOption(''))
      await openScreen(QuickPlayScreen, '/connected/quick-play?option=0&part=champion&slot=first')
      await pressOption('Annie')

      const release = hold(`GET ${LcuPaths.perks.quickPlaySelection(1, 'MIDDLE')}`)

      await click('Confirm')
      await change()
      await release()
      await settle(100)
      expect(calls).toEqual([])
    })
  })

  test('leaves as it is checked, or not at all, with the phone offline', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    try {
      await click('Confirm')
      onlineManager.setOnline(false)
      await release()
      expect(readCalls()).toEqual([SLOTS])
    } finally {
      onlineManager.setOnline(true)
    }
  })

  test('two taps in the same instant send a page once', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')

    const confirm = findButton('Confirm')

    confirm?.click()
    confirm?.click()
    flush()
    await settle(100)
    expect(readCalls()).toEqual([SLOTS])
  })
})

describe('the champion grid', () => {
  const CHAMPIONS = ['Ahri', 'Vi', 'Viktor', 'Zed'].map((name, index) => {
    return { id: index + 1, name }
  })

  function Swift() {
    return <ChampionGrid isLoaded suggests options={CHAMPIONS} value={0} onPick={() => {}} />
  }

  function Draft() {
    return <ChampionGrid isLoaded options={CHAMPIONS} value={0} onPick={() => {}} />
  }

  test.each(['en', 'es'])(
    'in Swift Play filters as it is typed, and its sheet suggests over the same search (%s)',
    async (language) => {
      await i18n.changeLanguage(language)
      await render(Swift)
      // Short for a small phone, but not its name
      expect(readSearchField()?.placeholder).toBe(i18n.t('lobby.quickPlay.searchSheet'))
      expect(readSearchField()?.getAttribute('aria-label')).toBe(i18n.t('lobby.quickPlay.search'))
      await typeIntoField(readSearchField(), 'vi')
      expect(readChampionTiles()).toEqual(['Vi', 'Viktor'])

      const opener = findButton(i18n.t('lobby.quickPlay.searchSuggestions'))

      opener?.focus()
      await click(i18n.t('lobby.quickPlay.searchSuggestions'))
      expect(readSheetSearchField()?.value).toBe('vi')
      expect(readSearchSuggestions()).toEqual(['Vi', 'Viktor'])

      // The grid waits for SEARCH
      await typeIntoField(readSheetSearchField(), 'z')
      expect(readSearchSuggestions()).toEqual(['Zed'])
      expect(readChampionTiles()).toEqual(['Vi', 'Viktor'])

      await clickInSheet(i18n.t('lobby.quickPlay.searchSheet'))
      await settle(600)
      expect(readChampionTiles()).toEqual(['Zed'])
      expect(readSearchField()?.value).toBe('z')
      expect(readSheetSearchField()).toBeNull()
      expect(document.activeElement).toBe(opener)
    },
  )

  test('goes over the keyboard as it opens on the search, once', async () => {
    const scrolled: (string | undefined)[] = []

    Object.assign(HTMLElement.prototype, {
      scrollIntoView(this: HTMLElement, { block }: ScrollIntoViewOptions) {
        scrolled.push(this.querySelector('input') === readSearchField() ? block : undefined)
      },
    })

    try {
      await render(Swift)
      setWindowHeight(277)
      setWindowHeight(640)
      expect(scrolled).toEqual([])

      readSearchField()?.focus()
      setWindowHeight(277)
      expect(scrolled).toEqual(['start'])

      // Its suggestions bar, a letter: nothing pulls it back from where the player scrolls
      setWindowHeight(260)
      await typeIntoField(readSearchField(), 'vi')
      expect(scrolled).toHaveLength(1)
      setWindowHeight(640)
      setWindowHeight(277)
      expect(scrolled).toHaveLength(2)
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    }
  })

  test('a suggestion searches its name, Enter does what SEARCH does, and closing changes nothing', async () => {
    await render(Swift)
    await click('Search suggestions')
    await clickInSheet('Viktor')
    expect(readChampionTiles()).toEqual(['Viktor'])

    await click('Search suggestions')
    await typeIntoField(readSheetSearchField(), 'zzz')
    expect(document.querySelector('[role="dialog"] [role="status"]')?.textContent).toBe('No champions match your search.')
    document.querySelector<HTMLElement>('[role="dialog"] button[aria-label="Back"]')?.click()
    flush()
    await settle()
    expect(readChampionTiles()).toEqual(['Viktor'])

    await click('Search suggestions')
    expect(readSheetSearchField()?.value).toBe('Viktor')
    await typeIntoField(readSheetSearchField(), '')
    readSheetSearchField()?.form?.requestSubmit()
    flush()
    await settle()
    expect(readChampionTiles()).toEqual(['Ahri', 'Vi', 'Viktor', 'Zed'])
  })

  test.each(['en', 'es'])('says there is no match only once the champions came (%s)', async (language) => {
    await i18n.changeLanguage(language)

    const path = LcuPaths.champions.queueChampionsMinimal(9, 480)

    transport.setState(
      path,
      CHAMPIONS.map((champion) => {
        return { ...champion, ownership: { owned: true } }
      }),
    )

    transport.setState(LcuPaths.lobby.lobby, createSwiftLobby({}))

    const release = hold(`GET ${path}`)

    await openScreen(QuickPlayScreen, '/connected/quick-play?option=0&part=champion&slot=first')
    await click(i18n.t('lobby.quickPlay.searchSuggestions'))
    await typeIntoField(readSheetSearchField(), 'vi')

    const status = document.querySelector('[role="dialog"] [role="status"]')

    expect(status?.textContent).toBe('')
    await release()
    expect(status?.textContent).toBe('')
    expect(readSearchSuggestions()).toEqual(['Vi', 'Viktor'])
    await typeIntoField(readSheetSearchField(), 'zzz')
    expect(status?.textContent).toBe(i18n.t('lobby.quickPlay.noChampions'))
  })

  test.each([
    ['en', 'Search', 'Search champions'],
    ['es', 'Buscar', 'Buscar campeones'],
  ])('has no sheet in champ select, where the search filters all the same (%s)', async (language, placeholder, name) => {
    await i18n.changeLanguage(language)
    await render(Draft)
    expect(findButton(i18n.t('lobby.quickPlay.searchSuggestions'))).toBeUndefined()
    expect(readSearchField()?.placeholder).toBe(placeholder)
    expect(readSearchField()?.getAttribute('aria-label')).toBe(name)
    await typeIntoField(readSearchField(), 'vi')
    expect(readChampionTiles()).toEqual(['Vi', 'Viktor'])
  })

  test.each([
    ['Sort by mastery', 'Sort by, most mastery first'],
    ['Sort by favorite', 'Sort by, favorites first'],
  ])('says it is in another order (%s), until it is cleared', async (order, name) => {
    await render(Swift)
    await click('Sort by')

    queryRadios(document.querySelector('[role="dialog"]') ?? document)
      .find((radio) => {
        return readRadioLabel(radio) === order
      })
      ?.click()

    flush()
    await clickInSheet('Apply')
    expect(findButton(name)).toBeDefined()
    expect(findButton('Sort by')).toBeUndefined()

    await click(name)
    await clickInSheet('Clear')
    expect(findButton('Sort by')).toBeDefined()
  })

  test('remembers the last selected position and sort filters when remounting while keeping search fresh', async () => {
    transport.setState(LcuPaths.perks.recommendedChampionPositions, {
      1: { recommendedPositions: ['MIDDLE'] },
      2: { recommendedPositions: ['JUNGLE'] },
      3: { recommendedPositions: ['MIDDLE'] },
      4: { recommendedPositions: ['MIDDLE'] },
    })

    transport.setState(LcuPaths.championMastery.localPlayer, [
      { championId: 1, championLevel: 5, championPoints: 1000 },
      { championId: 3, championLevel: 7, championPoints: 9000 },
      { championId: 4, championLevel: 6, championPoints: 5000 },
    ])

    await render(Draft)
    await typeIntoField(readSearchField(), 'ah')
    expect(readChampionTiles()).toEqual(['Ahri'])
    await typeIntoField(readSearchField(), '')

    const positionTrigger = findButton('Position')

    positionTrigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
    flush()
    await settle()

    const middleOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => {
      return option.textContent?.trim() === 'Middle'
    })

    middleOption?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
    middleOption?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 }))
    middleOption?.click()
    flush()
    await settle()
    expect(readChampionTiles()).toEqual(['Ahri', 'Viktor', 'Zed'])

    await click('Sort by')
    queryRadios(document.querySelector('[role="dialog"]') ?? document)
      .find((radio) => {
        return readRadioLabel(radio) === 'Sort by mastery'
      })
      ?.click()
    flush()
    await clickInSheet('Apply')
    expect(readChampionTiles()).toEqual(['Viktor', 'Zed', 'Ahri'])

    await typeIntoField(readSearchField(), 'vi')
    expect(readChampionTiles()).toEqual(['Viktor'])

    // Remounting ChampionGrid restores both position and sort, while search resets to empty.
    await render(Draft)
    expect(readSearchField()?.value).toBe('')
    expect(findButton('Sort by, most mastery first')).toBeDefined()
    expect(readChampionTiles()).toEqual(['Viktor', 'Zed', 'Ahri'])
  })
})

describe('the controls the toasts stay over', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test("are the lobby's, with IN QUEUE's while it rises over them", async () => {
    await openLobby(createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }))
    expect(readToastFoot()).toBe('80px')
    await emit(LcuPaths.matchmaking.search, { isCurrentlyInQueue: true, searchState: 'Searching' })
    await emit(LcuPaths.gameflow.phase, 'Matchmaking')
    expect(findButton('Quit')).toBeDefined()
    expect(readToastFoot()).toBe('160px')
  })

  test("are a custom game's", async () => {
    await openLobby(createCustomLobby())
    expect(readToastFoot()).toBe('80px')
  })

  test.each<[string, () => JSX.Element, object]>([
    ['/connected/quick-play?option=0&part=rune&slot=first', QuickPlayScreen, createSwiftLobby({})],
    ['/connected/select-position?slot=first', SelectPositionScreen, createLobby({ showPositionSelector: true })],
  ])("are the picker's (%s)", async (url, Screen, lobby) => {
    transport.setState(LcuPaths.lobby.lobby, lobby)
    await openScreen(Screen, url)
    expect(findButton('Confirm')).toBeDefined()
    expect(readToastFoot()).toBe('80px')
  })
})

async function pressOption(name: string): Promise<void> {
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

function readScreen(): string | null | undefined {
  return document.querySelector('main')?.textContent
}

// How the phone hears of a change made from the PC: by its event, or only once it asks again
async function changeFromPc(lobby: object, how: string): Promise<void> {
  if (how === 'by its event') {
    await emit(LcuPaths.lobby.lobby, lobby)
  } else {
    transport.setState(LcuPaths.lobby.lobby, lobby)
  }
}

const HOW = ['by its event', 'when asked again']
const QUEUES_WITHOUT_SLOTS: [string, object][] = [
  ['ARAM, which says nothing of them', { gameMode: 'ARAM', mapId: 12, queueId: 450 }],
  [
    'Co-op vs. AI, which says it has none',
    { gameMode: 'SWIFTPLAY', queueId: 870, showPositionSelector: false, showQuickPlaySlotSelection: false },
  ],
  ['a queue whose catalog says it has none', { gameMode: 'SWIFTPLAY', queueId: 900 }],
]
const CATALOG = [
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

// What the lobby's own screen asks of whoever opens a picker, asked again of the one left open
// `create` makes a lobby of a queue, which says nothing of its pickers without `flags`
function testPicker(
  open: (lobby?: object) => Promise<void>,
  pick: () => Promise<void>,
  create: (queueId: number, flags?: object) => object,
): void {
  const SEARCHING = { isCurrentlyInQueue: true, searchState: 'Searching' }

  test.each<[string, [string, unknown, number?]]>([
    ['the search starts', [LcuPaths.matchmaking.search, SEARCHING]],
    ['the lobby is gone', [LcuPaths.lobby.lobby, null, 404]],
  ])('once %s, it goes back to the lobby and writes nothing', async (_name, event) => {
    await open()
    await pick()

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    await click('Confirm')
    await emit(...event)
    await release()
    await settle(100)
    expect(calls).toEqual([])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test('writes nothing in a search only the client knows of yet', async () => {
    await open()
    await pick()
    transport.setState(LcuPaths.matchmaking.search, SEARCHING)
    await click('Confirm')
    expect(calls).toEqual([])
  })

  test.each([
    ['has none', 900, 0],
    ['has them', 901, 1],
  ])('confirmed before the catalog came, which says the queue %s', async (_name, queueId, sent) => {
    const release = hold(`GET ${LcuPaths.gameQueues.queues}`)

    await open(create(queueId))
    await pick()
    await click('Confirm')
    expect(calls).toEqual([])
    await release()
    await settle(100)
    expect(calls).toHaveLength(sent)
    expect(readScreen()).toBe('/connected/lobby')
  })

  describe('confirmed after reconnecting, while the catalog is asked for again', () => {
    const { queues } = LcuPaths.gameQueues
    const FLAGS = { showPositionSelector: true, showQuickPlaySlotSelection: true }

    async function openWithoutCatalog(lobby: object): Promise<void> {
      replies.set(queues, 404)
      useRelayStore.setState({ status: 'connected' })
      await open(lobby)
      await pick()
      expect(reads.get(queues)).toBe(1)
      replies.delete(queues)
    }

    async function loseAndConnect(): Promise<void> {
      useRelayStore.getState().lose('pc')
      flush()
      useRelayStore.getState().setConnected()
      flush()
      await settle()
      expect(reads.get(queues)).toBe(2)
    }

    test.each<{ flags: object; name: string; queueId: number; sent: number; status?: number }>([
      { flags: {}, name: 'says the queue has none', queueId: 900, sent: 0 },
      { flags: {}, name: 'says the queue has them', queueId: 901, sent: 1 },
      { flags: {}, name: "still isn't there", queueId: 900, sent: 1, status: 404 },
      { flags: FLAGS, name: 'says less than the lobby itself', queueId: 900, sent: 1 },
    ])('and it $name', async ({ flags, queueId, sent, status }) => {
      await openWithoutCatalog(create(queueId, flags))

      if (status !== undefined) {
        replies.set(queues, status)
      }

      const release = hold(`GET ${queues}`)

      await loseAndConnect()
      await click('Confirm')
      expect(calls).toEqual([])
      await release()
      await settle(100)
      expect(calls).toHaveLength(sent)
      expect(readScreen()).toBe('/connected/lobby')
      expect(reads.get(queues)).toBe(2)
    })

    test.each<[string, object, number]>([
      ['waits for another try without it', {}, 0],
      ["goes by the lobby's own word", FLAGS, 1],
    ])('and it fails, %s', async (_name, flags, sent) => {
      await openWithoutCatalog(create(901, flags))

      const { promise, reject } = Promise.withResolvers<void>()

      holds.set(`GET ${queues}`, promise)
      await loseAndConnect()
      await click('Confirm')
      expect(calls).toEqual([])
      holds.delete(`GET ${queues}`)
      reject(new Error('timeout'))
      await settle(100)
      expect(calls).toHaveLength(sent)

      if (sent === 0) {
        await click('Confirm')
      }

      expect(calls).toHaveLength(1)
      expect(readScreen()).toBe('/connected/lobby')
    })
  })
}

describe.each([
  { change: { spell2: 12 }, part: 'spells', pick: 'Exhaust', saved: { spell1: 3, spell2: 12 } },
  { change: { championId: 99 }, part: 'champion', pick: 'Annie', saved: { championId: 1 } },
  { change: { positionPreference: 'TOP' }, part: 'position', pick: 'Jungle', saved: { positionPreference: 'JUNGLE' } },
  { change: { championId: 99 }, part: 'rune', pick: 'Mine', saved: { championId: 99, perks: expect.stringContaining('8010') } },
])("a Swift Play option's $part, left open", ({ change, part, pick, saved }) => {
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`
  const FIRST = {
    championId: 103,
    // No page of the player's, which can stay as it is
    perks: JSON.stringify({ perkIds: [8021], perkStyle: 8000, perkSubStyle: 8400 }),
    positionPreference: 'MIDDLE',
    skinId: 103_000,
    spell1: 4,
    spell2: 14,
  }
  const SECOND = { championId: 22, perks: '', positionPreference: 'BOTTOM', skinId: 22_000, spell1: 4, spell2: 7 }

  function createOptions(first: object = {}, me: object = {}) {
    return { ...createSwiftLobby({ playerSlots: [{ ...FIRST, ...first }, SECOND], ...me }), partyId: 'A' }
  }

  async function open(lobby: object = createOptions()): Promise<void> {
    transport.setState(
      LcuPaths.assetServing.summonerSpells,
      (
        [
          [4, 'Flash'],
          [14, 'Ignite'],
          [3, 'Exhaust'],
          [12, 'Teleport'],
          [7, 'Heal'],
          [11, 'Smite'],
        ] as const
      ).map(([id, name]) => {
        return { gameModes: ['SWIFTPLAY'], iconPath: '', id, name, summonerLevel: 1 }
      }),
    )

    transport.setState(LcuPaths.perks.pages, [
      {
        id: 7,
        isActive: true,
        isEditable: true,
        name: 'Mine',
        order: 0,
        primaryStyleId: 8000,
        selectedPerkIds: [8010],
        subStyleId: 8400,
      },
    ])

    ;[480, 900, 901].forEach((queueId) => {
      transport.setState(LcuPaths.champions.queueChampionsMinimal(9, queueId), [
        { id: 1, name: 'Annie', ownership: { owned: true } },
        { id: 99, name: 'Lux', ownership: { owned: true } },
      ])
    })

    transport.setState(LcuPaths.gameQueues.queues, CATALOG)
    transport.setState(LcuPaths.lobby.lobby, lobby)
    await openScreen(QuickPlayScreen, `/connected/quick-play?option=0&part=${part}&slot=first`)
  }

  testPicker(
    open,
    () => {
      return pressOption(pick)
    },
    (queueId, flags) => {
      return { ...createOptions(), gameConfig: createLobby({ gameMode: 'SWIFTPLAY', queueId, ...flags }).gameConfig }
    },
  )

  test.each(HOW)('without a champion anymore, heard of %s, is only there for what comes before one', async (how) => {
    const isAfter = part === 'spells' || part === 'rune'

    await open()
    await changeFromPc(createOptions({ championId: 0 }), how)

    for (let tap = 0; tap < 2 && readScreen() !== '/connected/lobby'; tap += 1) {
      await pressOption(pick)
      await click('Confirm')
      await settle(100)
    }

    expect(calls).toHaveLength(isAfter ? 0 : 1)
    expect(readScreen()).toBe('/connected/lobby')
  })

  test.each(HOW)("doesn't write what was picked over a change from the PC, heard of %s, and starts from it", async (how) => {
    await open()
    await pressOption(pick)
    await changeFromPc(createOptions(change), how)

    if (how === 'when asked again') {
      await click('Confirm')
      await settle(100)
      expect(calls).toEqual([])
      expect(readAlerts()).toEqual(["Couldn't save your pick."])
    }

    await pressOption(pick)
    await click('Confirm')

    expect(calls).toEqual([
      { body: [expect.objectContaining({ ...change, ...saved }), expect.objectContaining(SECOND)], path: SLOTS },
    ])

    expect(readScreen()).toBe('/connected/lobby')
  })

  test.each(HOW)('sends nothing on more taps after a change from the PC, heard of %s', async (how) => {
    await open()
    await pressOption(pick)
    await changeFromPc(createOptions(change), how)
    await click('Confirm')
    await settle(100)

    if (how === 'when asked again') {
      await click('Confirm')
    }

    expect(calls).toEqual([])
    // Nothing of the player's is left to save
    expect(readScreen()).toBe('/connected/lobby')
  })

  test('takes nothing back when nothing was picked', async () => {
    await open()
    await emit(LcuPaths.lobby.lobby, createOptions(change))
    await click('Confirm')
    expect(calls).toEqual([])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test('goes to the lobby after its own change, even if its event comes first', async () => {
    await open()
    await pressOption(pick)

    const release = hold(SLOTS)

    await click('Confirm')
    expect(calls).toHaveLength(1)

    const [{ body } = { body: null }] = calls

    await emit(LcuPaths.lobby.lobby, createSwiftLobby({ playerSlots: body }))
    expect(findButton('Confirm')?.disabled).toBe(true)
    await release()
    expect(readScreen()).toBe('/connected/lobby')
    expect(calls).toHaveLength(1)
  })

  test.each([
    ["another account's, with the same options", { summonerId: 10 }, 0],
    ["the player's own", {}, 1],
  ])('while the client answers, the lobby is %s', async (_name, me, sent) => {
    await open()
    await pressOption(pick)

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    await click('Confirm')
    await emit(LcuPaths.lobby.lobby, createOptions({}, me))
    await release()
    expect(calls).toHaveLength(sent)
  })

  describe.each(HOW)('with the queue changed from the PC, heard of %s', (how) => {
    test.each(QUEUES_WITHOUT_SLOTS)('to %s, it goes back to the lobby and writes nothing', async (_name, gameConfig) => {
      await open()
      await pressOption(pick)

      const lobby = createOptions()

      // Its options may well still be there
      await changeFromPc({ ...lobby, gameConfig: { ...createLobby(gameConfig).gameConfig } }, how)

      if (how === 'when asked again') {
        await click('Confirm')
        await settle(100)
      }

      expect(calls).toEqual([])
      expect(readScreen()).toBe('/connected/lobby')
    })

    test('to one with slots that only its catalog tells of, it stays, and saves what is picked there', async () => {
      await open()
      await changeFromPc({ ...createOptions(), gameConfig: createLobby({ gameMode: 'BRAWL', queueId: 901 }).gameConfig }, how)
      await pressOption(pick)
      await click('Confirm')

      if (how === 'when asked again') {
        await settle(100)
        expect(calls).toEqual([])
        await pressOption(pick)
        await click('Confirm')
      }

      expect(readCalls()).toEqual([SLOTS])
    })
  })
})

describe('a Swift Play save left on its way', () => {
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`
  const FIRST = {
    championId: 103,
    perks: JSON.stringify({ perkIds: [8021], perkStyle: 8000, perkSubStyle: 8400 }),
    positionPreference: 'MIDDLE',
    skinId: 103_000,
    spell1: 4,
    spell2: 14,
  }
  const SECOND = { ...FIRST, championId: 22, positionPreference: 'BOTTOM', skinId: 22_000 }
  const PAGE_7 = createPerkPage(7, [8010])
  const PAGE_8 = createPerkPage(8, [8005])

  function createOptions(first: object = {}, lobby: object = {}) {
    return { ...createSwiftLobby({ playerSlots: [{ ...FIRST, ...first }, SECOND] }), partyId: 'A', ...lobby }
  }

  async function open(part: string): Promise<void> {
    transport.setState(
      LcuPaths.assetServing.summonerSpells,
      (
        [
          [1, 'Cleanse'],
          [3, 'Exhaust'],
          [4, 'Flash'],
          [12, 'Teleport'],
          [14, 'Ignite'],
        ] as const
      ).map(([id, name]) => {
        return { gameModes: ['SWIFTPLAY'], iconPath: '', id, name, summonerLevel: 1 }
      }),
    )

    transport.setState(LcuPaths.perks.pages, [PAGE_7, PAGE_8])

    transport.setState(LcuPaths.champions.queueChampionsMinimal(9, 480), [
      { id: 1, name: 'Annie', ownership: { owned: true } },
      { id: 99, name: 'Lux', ownership: { owned: true } },
      { id: 103, name: 'Ahri', ownership: { owned: true } },
    ])

    transport.setState(LcuPaths.lobby.lobby, createOptions())
    await openScreen(QuickPlayScreen, `/connected/quick-play?option=0&part=${part}&slot=first`)
  }

  // Confirms a pick, and leaves for the lobby before it's answered
  async function saveAndLeave(part: string, pick: string): Promise<() => Promise<void>> {
    await open(part)
    await pressOption(pick)

    const release = hold(SLOTS)

    await click('Confirm')
    expect(readCalls()).toEqual([SLOTS])
    await goTo('/connected/lobby')

    return release
  }

  // The options the client was sent last, as it keeps them
  function createSent(lobby: object = {}) {
    return createOptions(readFirstSlot(calls.at(-1)?.body), lobby)
  }

  // How the client's own word of the save comes: its event before or after the answer, or only when asked again
  async function answer(release: () => Promise<void>, order: string, lobby = createSent()): Promise<void> {
    if (order === 'event, then answer') {
      await emit(LcuPaths.lobby.lobby, lobby)
      await release()
    } else if (order === 'answer, then event') {
      await release()
      await emit(LcuPaths.lobby.lobby, lobby)
    } else {
      transport.setState(LcuPaths.lobby.lobby, lobby)
      await release()
    }

    await settle(100)
  }

  const ORDERS = ['event, then answer', 'answer, then event', 'asked again']

  describe.each(ORDERS)('and heard of by %s', (order) => {
    test.each(['before', 'after'])("keeps D's new spell as F is saved, picked %s it", async (when) => {
      const release = await saveAndLeave('spells', 'Cleanse')

      await openQuickPlayPart('spells', 'second')

      if (when === 'before') {
        await pressOption('Exhaust')
        expect(findButton('Confirm')?.disabled).toBe(true)
        await answer(release, order)
      } else {
        await answer(release, order)
        await pressOption('Exhaust')
      }

      await click('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SLOTS, SLOTS])
      expect(readLastSentSlot()).toMatchObject({ spell1: 1, spell2: 3 })
    })

    test.each([
      ['spells', 'Cleanse'],
      ['champion', 'Annie'],
      ['position', 'Top'],
      ['rune', 'Page 7'],
    ])('leaves its %s as they are when nothing else is picked', async (part, pick) => {
      const release = await saveAndLeave(part, pick)

      await openQuickPlayPart(part)
      await answer(release, order)
      await click('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SLOTS])
      expect(readScreen()).toBe('/connected/lobby')
    })

    test('takes no runes picked for the champion it changes', async () => {
      const release = await saveAndLeave('champion', 'Annie')

      await openQuickPlayPart('rune')
      await pressOption('Page 8')
      await answer(release, order, createOptions({ championId: 1, skinId: 1000 }))

      if (order !== 'answer, then event') {
        await click('Confirm')
        await settle(100)
      }

      expect(readCalls()).toEqual([SLOTS])
    })

    test('keeps the runes picked meanwhile for the same champion', async () => {
      const release = await saveAndLeave('position', 'Top')

      await openQuickPlayPart('rune')
      await pressOption('Page 8')
      await answer(release, order)
      await click('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SLOTS, SLOTS])

      expect(readLastSentSlot()).toMatchObject({
        championId: 103,
        perks: expect.stringContaining('8005'),
        positionPreference: 'TOP',
      })
    })
  })

  test.each([
    ['another champion', { championId: 1, positionPreference: 'TOP' }, {}],
    ['another lobby', { positionPreference: 'TOP' }, { partyId: 'B' }],
  ])('sends no runes picked before the PC brings %s, as it is answered', async (_name, first, lobby) => {
    const release = await saveAndLeave('position', 'Top')

    await emit(LcuPaths.lobby.lobby, createSent())
    await openQuickPlayPart('rune')
    await pressOption('Page 8')
    await emit(LcuPaths.lobby.lobby, createOptions(first, lobby))
    await release()
    await settle(100)
    await click('Confirm')
    await settle(100)
    expect(readCalls()).toEqual([SLOTS])
  })

  test('rejected, leaves the options as they were and the next pick on them', async () => {
    const release = await saveAndLeave('spells', 'Cleanse')

    replies.set(SLOTS, 500)
    await openQuickPlayPart('spells', 'second')
    await pressOption('Exhaust')
    await release()
    await settle(100)
    expect(readAlerts()).toEqual([])
    replies.clear()
    await click('Confirm')
    await settle(100)
    expect(readLastSentSlot()).toMatchObject({ spell1: 4, spell2: 3 })
  })

  test('never leaves the same spell on both keys', async () => {
    const release = await saveAndLeave('spells', 'Cleanse')

    await openQuickPlayPart('spells', 'second')
    await pressOption('Cleanse')
    await answer(release, 'asked again')
    await click('Confirm')
    await settle(100)
    expect(readCalls()).toEqual([SLOTS])
  })
})

async function openPositionPicker(lobby: object = createDraftLobby()): Promise<void> {
  transport.setState(LcuPaths.gameQueues.queues, CATALOG)
  transport.setState(LcuPaths.lobby.lobby, lobby)
  transport.mockGameflowPhase('Lobby')
  await openScreen(SelectPositionScreen, '/connected/select-position?slot=first')
  await pressOption('Top')
  await pressOption('Middle')
}

describe('the positions, left open', () => {
  const ROLES = `PUT ${LcuPaths.lobby.localMemberPositionPreferences}`

  test('a pending save cannot go back again after leaving the picker', async () => {
    await openPositionPicker()
    const release = hold(ROLES)

    await click('Confirm')
    expect(readCalls()).toEqual([ROLES])
    await click('Back')
    await goTo('/connected/create-lobby')
    await release()
    expect(readScreen()).toBe('/connected/create-lobby')
  })

  test('leaving before the lobby answers cancels the position write', async () => {
    await openPositionPicker()
    const release = holdNextRead(LcuPaths.lobby.lobby)

    await click('Confirm')
    await goTo('/connected/create-lobby')
    await release()
    expect(calls).toEqual([])
  })

  testPicker(
    openPositionPicker,
    async () => {},
    (queueId, flags) => {
      return createDraftLobby({}, { queueId, ...flags })
    },
  )

  test('are saved, and it goes to the lobby even if their event comes first', async () => {
    await openPositionPicker()

    const release = hold(ROLES)

    await click('Confirm')

    expect(calls).toEqual([
      { body: expect.objectContaining({ firstPreference: 'TOP', secondPreference: 'MIDDLE' }), path: ROLES },
    ])

    await emit(LcuPaths.lobby.lobby, createDraftLobby({ firstPositionPreference: 'TOP', secondPositionPreference: 'MIDDLE' }))
    await release()
    expect(readScreen()).toBe('/connected/lobby')
    expect(calls).toHaveLength(1)
  })

  test.each(HOW)('are not over ones changed from the PC, heard of %s', async (how) => {
    await openPositionPicker()
    await changeFromPc(createDraftLobby({ firstPositionPreference: 'BOTTOM', secondPositionPreference: 'UTILITY' }), how)

    if (how === 'when asked again') {
      await click('Confirm')
      await settle(100)
      expect(calls).toEqual([])
      expect(readAlerts()).toHaveLength(1)
    }

    await pressOption('Jungle')
    await click('Confirm')

    expect(calls).toEqual([
      { body: expect.objectContaining({ firstPreference: 'JUNGLE', secondPreference: 'UTILITY' }), path: ROLES },
    ])
  })

  describe.each(HOW)('with the queue changed from the PC, heard of %s', (how) => {
    test.each([
      ['ARAM', { gameMode: 'ARAM', mapId: 12, queueId: 450 }],
      ['Co-op vs. AI', { gameMode: 'SWIFTPLAY', queueId: 870, showPositionSelector: false, showQuickPlaySlotSelection: false }],
      ['Swift Play', { gameMode: 'SWIFTPLAY', queueId: 480, showQuickPlaySlotSelection: true }],
      ['a queue whose catalog says it has none', { gameMode: 'CLASSIC', queueId: 900 }],
    ])('to %s, it goes back to the lobby and writes nothing', async (_name, gameConfig) => {
      await openPositionPicker()
      await changeFromPc(createDraftLobby({}, gameConfig), how)

      if (how === 'when asked again') {
        await click('Confirm')
        await settle(100)
      }

      expect(calls).toEqual([])
      expect(readScreen()).toBe('/connected/lobby')
    })

    test.each([
      ['Nexus Blitz', { gameMode: 'NEXUSBLITZ', queueId: 1300, showPositionSelector: true }],
      ['a queue whose catalog asks for them', { gameMode: 'BRAWL', queueId: 901 }],
    ])('to %s, it stays, and asks for them again', async (_name, gameConfig) => {
      await openPositionPicker()
      await changeFromPc(createDraftLobby({}, gameConfig), how)

      if (how === 'when asked again') {
        await click('Confirm')
        await settle(100)
        expect(calls).toEqual([])
      }

      expect(findButton('Confirm')?.disabled).toBe(true)
      await pressOption('Top')
      await pressOption('Middle')
      await click('Confirm')
      expect(readCalls()).toEqual([ROLES])
    })
  })

  test('are not left for later with the phone offline, nor sent over a search once back', async () => {
    await openPositionPicker()

    const release = hold(`GET ${LcuPaths.lobby.lobby} #${(reads.get(LcuPaths.lobby.lobby) ?? 0) + 1}`)

    try {
      await click('Confirm')
      onlineManager.setOnline(false)
      await release()
      await settle(100)
      expect(readCalls()).toEqual([ROLES])
    } finally {
      onlineManager.setOnline(true)
      flush()
    }

    await settle(100)
    expect(readCalls()).toEqual([ROLES])
  })

  test('champ select has its own way out', async () => {
    await openPositionPicker()
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await emit(LcuPaths.lobby.lobby, null, 404)
    expect(readScreen()).not.toBe('/connected/lobby')
  })
})

describe('over the real transport, whose first read of what it observes comes late', () => {
  const PARTY = { partyId: 'A' }
  const CUSTOM = { ...createCustomLobby(), ...PARTY }
  const SWIFT = createSwiftLobby({ isLeader: true })
  const SWIFT_LOBBY = { ...SWIFT, members: [SWIFT.localMember, { ...FRIEND, memberData: { isPlayerReady: 'true' } }], ...PARTY }
  const PENALTY = { errors: [{ errorType: 'QUEUE_DODGER', penaltyTimeRemaining: 90 }], searchState: 'Canceled' }
  const PAGE = {
    id: 7,
    isActive: true,
    isEditable: true,
    name: 'Mine',
    order: 0,
    primaryStyleId: 8000,
    selectedPerkIds: [8010],
    subStyleId: 8400,
  }
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`
  const RUNES_SENT = [
    `PUT ${LcuPaths.perks.page(7)}`,
    `PUT ${LcuPaths.perks.currentPage}`,
    `PATCH ${LcuPaths.champSelect.mySelection}`,
  ]

  const mounts = ['panel', 'concurrent', 'layout first'] as const

  async function openRunes(mount: (typeof mounts)[number] = 'panel'): Promise<void> {
    function renderScreen(Screen: () => JSX.Element) {
      if (mount === 'panel') {
        return render(Screen)
      }

      transport.mockGameflowPhase('ChampSelect')

      return render(() => {
        const { phase } = useGameflowNavigation()

        return (
          <>
            <TurnNotifications />

            <Show when={mount === 'concurrent' || phase() === 'ChampSelect'}>
              <Screen />
            </Show>
          </>
        )
      }, '/connected/champ-select')
    }

    transport.setState(LcuPaths.perks.pages, [PAGE])
    transport.setState(LcuPaths.perks.currentPage, PAGE)
    transport.setState(LcuPaths.champSelect.session, createChampSelectSession({ championId: 103 }))
    transport.setState(LcuPaths.gameflow.session, createAramGameflow(false))

    transport.setState(RUNES, [
      {
        keystone: { id: 8010 },
        perks: [{ id: 8010 }],
        primaryPerkStyleId: 8000,
        secondaryPerkStyleId: 8400,
        summonerSpellIds: [4, 32],
      },
    ])

    await renderScreen(() => {
      const champSelect = useChampSelect()

      return <RunesPanel actionSlot={null} champSelect={champSelect} />
    })

    await click('Recommender')
  }

  describe.each(mounts)('session snapshot with layout observers: %s', (mount) => {
    test.each(['during', 'after'])('a snapshot arriving %s the private read cannot reopen runes', async (when) => {
      const { path, queryKey } = champSelectSessionDescriptor

      connectRealTransport()

      const releaseSnapshot = hold(`GET ${path} #2`)

      await openRunes(mount)
      expect(reads.get(path)).toBe(2)
      expect(queryClient.getQueryData(queryKey)).toMatchObject({ queueId: 450 })
      expect(document.querySelector('[aria-label="Edit Mine"]')).not.toBeNull()

      const version = queryClient.getQueryState(queryKey)?.dataUpdateCount ?? 0
      const releasePrivate = when === 'during' ? hold(`GET ${path} #3`) : undefined

      transport.setState(path, { ...createChampSelectSession({ championId: 103 }), queueId: 2400 })
      await clickInSheet('Confirm')
      expect(reads.get(path)).toBe(3)

      if (!releasePrivate) {
        expect(document.querySelector('[aria-label="Edit Mine"]')).toBeNull()
        expect(queryClient.getQueryData(queryKey)).toMatchObject({ queueId: 2400 })
      }

      await releaseSnapshot()
      await releasePrivate?.()
      expect(readCalls()).toEqual([])

      expect({
        edit: document.querySelector('[aria-label="Edit Mine"]') !== null,
        session: queryClient.getQueryData(queryKey),
      }).toMatchObject({ edit: false, session: { queueId: 2400 } })

      expect(queryClient.getQueryState(queryKey)?.dataUpdateCount).toBe(version + 1)
      expect(reads.get(path)).toBe(3)
      await emit(path, createChampSelectSession({ championId: 103 }))
      expect(queryClient.getQueryData(queryKey)).toMatchObject({ queueId: 450 })
      expect(document.querySelector('[aria-label="Edit Mine"]')).not.toBeNull()
      expect(readCalls()).toEqual([])
    })
  })

  test('a late observer map cannot lift a newer private veto', async () => {
    const { path, queryKey } = gameflowSessionDescriptor

    connectRealTransport()

    const release = hold(`GET ${path} #2`)

    await openRunes()
    expect(reads.get(path)).toBe(2)
    transport.setState(path, createAramGameflow(true))
    await clickInSheet('Confirm')
    expect(reads.get(path)).toBe(3)
    expect(queryClient.getQueryData(queryKey)).toMatchObject({ map: { suppressesRunes: true } })
    await release()
    expect(queryClient.getQueryData(queryKey)).toMatchObject({ map: { suppressesRunes: true } })
    expect(readCalls()).toEqual([])
    await emit(path, createAramGameflow(false))
    expect(queryClient.getQueryData(queryKey)).toMatchObject({ map: { suppressesRunes: false } })
  })

  interface Flow {
    // Another of what's read: nothing may be written on it
    changed: object
    name: string
    open: () => Promise<void>
    path: string
    press: () => Promise<void>
    // Which of the reads as it opens is the observer's, after the screen's own: the last
    read?: number
    // Which one is the write's own: the next, unless the screen asks again after what's sent first
    readLast?: number
    // What closed as it failed
    reopen?: () => Promise<void>
    // Written before the rest is even read
    sentFirst?: string[]
    sent: string[]
  }

  const SEARCH_FLOW = {
    open: () => {
      return openLobby(SWIFT_LOBBY)
    },
    press: () => {
      return click('Find match')
    },
    sent: [`PUT ${READY}`, `POST ${SEARCH}`],
    sentFirst: [`PUT ${READY}`],
  }
  const RUNES_FLOW = {
    open: openRunes,
    press: () => {
      return clickInSheet('Confirm')
    },
    sent: RUNES_SENT,
  }

  const FLOWS: Flow[] = [
    {
      changed: { ...CUSTOM, partyId: 'B' },
      name: 'a leave, in another lobby',
      open: async () => {
        await openLobby(CUSTOM)
        await click('Leave lobby')
      },
      path: LcuPaths.lobby.lobby,
      press: () => {
        return click('Leave')
      },
      reopen: () => {
        return click('Leave lobby')
      },
      sent: [`DELETE ${LcuPaths.lobby.lobby}`],
    },
    {
      changed: { ...CUSTOM, partyId: 'B' },
      name: 'an invitation, in another lobby',
      open: async () => {
        transport.setState(LcuPaths.social.friends, [
          { availability: 'chat', gameName: 'Braum', gameTag: 'LAN', id: 'braum@pvp', puuid: 'braum', summonerId: 2 },
        ])

        transport.setState(LcuPaths.lobby.invitations, [])
        await openLobby(CUSTOM)
        await pickBraumFromInviteSheet()
      },
      path: LcuPaths.lobby.lobby,
      press: () => {
        return click('Send invites')
      },
      reopen: pickBraumFromInviteSheet,
      sent: [`POST ${LcuPaths.lobby.invitations}`],
    },
    {
      changed: { ...SWIFT_LOBBY, partyId: 'B' },
      name: "a Swift Play option's position, in another lobby",
      open: async () => {
        transport.setState(LcuPaths.lobby.lobby, SWIFT_LOBBY)
        await openScreen(QuickPlayScreen, '/connected/quick-play?option=0&part=position&slot=first')
        await pressOption('Jungle')
      },
      path: LcuPaths.lobby.lobby,
      press: () => {
        return click('Confirm')
      },
      sent: [SLOTS],
    },
    {
      ...SEARCH_FLOW,
      changed: { ...SWIFT_LOBBY, partyId: 'B' },
      name: 'a search, in another lobby',
      path: LcuPaths.lobby.lobby,
      readLast: 4,
    },
    {
      ...SEARCH_FLOW,
      changed: { ...SWIFT_LOBBY, canStartActivity: false },
      name: 'a search, in a lobby that can no longer start one',
      path: LcuPaths.lobby.lobby,
      readLast: 4,
    },
    { ...SEARCH_FLOW, changed: PENALTY, name: 'a search, after a penalty', path: LcuPaths.matchmaking.search, read: 3 },
    {
      ...RUNES_FLOW,
      changed: createChampSelectSession({ championId: 22 }),
      name: 'a rune page, for another champion',
      path: LcuPaths.champSelect.session,
    },
    {
      ...RUNES_FLOW,
      changed: createAramGameflow(true),
      name: 'a rune page, once the map hides runes',
      path: LcuPaths.gameflow.session,
    },
  ]

  describe.each(FLOWS)(
    '$name',
    ({ changed, open, path, press, read = 2, reopen = async () => {}, readLast = read + 1, sent, sentFirst = [] }) => {
      // Resolves with what lets the first read of the observer go
      async function openHeld(): Promise<() => Promise<void>> {
        connectRealTransport()

        const release = hold(`GET ${path} #${read}`)

        await open()
        expect(reads.get(path)).toBe(read)

        return release
      }

      // Nobody says whether the answer or the event is the newer one
      async function readOriginal(): Promise<Record<string, unknown>> {
        const { content } = await transport.request(path)

        reads.set(path, read)

        return isRecord(content) ? { ...content } : {}
      }

      test.each([...HOW, 'by an answer its event contradicts'])('nothing is written on it, heard of %s', async (how) => {
        const releaseFirst = await openHeld()
        const original = await readOriginal()
        const releaseLast = hold(`GET ${path} #${readLast}`)

        if (how !== 'by its event') {
          transport.setState(path, changed)
        }

        await press()
        expect(reads.get(path)).toBe(readLast)
        expect(readCalls()).toEqual(sentFirst)

        if (how !== 'when asked again') {
          await emit(path, how === 'by its event' ? changed : original)
        }

        await releaseFirst()
        await releaseLast()
        expect(readCalls()).toEqual(sentFirst)

        // The client is back to what it was, so another try goes through
        if (how === 'by an answer its event contradicts') {
          await settle(300)
          await reopen()
          await press()
          await settle(300)
          expect(readCalls()).toEqual([...sentFirst, ...sent])
        }
      })

      test.each(['while it is asked again', 'before', 'never'])(
        'goes through when nothing changed, with that read %s',
        async (when) => {
          const releaseFirst = await openHeld()
          const original = await readOriginal()

          if (when === 'before') {
            await releaseFirst()
          }

          const releaseLast = hold(`GET ${path} #${readLast}`)

          await press()
          expect(readCalls()).toEqual(sentFirst)

          if (when === 'while it is asked again') {
            await releaseFirst()
            // Something else changed, which is no matter of this
            await emit(path, { ...original, partyType: 'open' })
          }

          await releaseLast()
          expect(readCalls()).toEqual(sent)
        },
      )
    },
  )
})
