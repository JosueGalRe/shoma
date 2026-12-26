import { act } from 'react'

import { LcuPaths, type LcuResult, MobileOpcode } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { createLcuQueryOptions, lobbySessionDescriptor } from '@/core/lcu/queries'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { LcuTransport } from '@/core/relay/lcu-transport'
import { RelayClientState } from '@/core/relay/relay-client'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { Puuid, SummonerId } from '@/core/types/branded'
import { useRelayStore } from '@/core/state/relay-store'
import { initialUiStoreState, useUiStore } from '@/core/state/ui-store'
import { useChampSelect } from '@/features/champ-select'
import { ChatInviteButton } from '@/features/social/components/chat-invite-button'
import { RuneRecommender } from '@/features/champ-select/components/rune-recommender'
import { useStickyLobbyStore } from '@/features/lobby/lobby-store'
import { i18n } from '@/i18n/config'
import { RunesPanel } from '@/routes/connected/champ-select/-components/runes-panel'
import { LobbyRouteComponent } from '@/routes/connected/lobby/-route-component'
import { SelectPositionRouteComponent } from '@/routes/connected/select-position/-route-component'
import { QuickPlayRouteComponent } from '@/routes/connected/quick-play/-route-component'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

import { MockRelayClient } from '../helpers/mock-relay-client'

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

let root: Root | null = null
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
let queryClient: QueryClient

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return realTransport ?? transport
    },
  }
})

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, ms)
    })
  })
}

function createLobby(gameConfig: object, { me = {}, members = [], ...lobby }: { me?: object; members?: object[] } & object = {}) {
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
        return { botChampionId: 1, botId: 'Bot_1', botPosition: 'MIDDLE', botUuid: 'uuid-1', gameName: 'Annie', isBot: true, ...bot }
      }),
      isCustom: true,
      queueId: 3100,
    },
    lobby,
  )
}

async function render(component: () => React.ReactNode, url = '/connected/lobby'): Promise<void> {
  const rootRoute = createRootRoute()
  // The lobby too, when it opens another screen
  const paths = [...new Set([url.replace(/\?.*/, ''), '/connected/create-lobby', '/connected/lobby'])]
  const routes = paths.map((path, index) => {
    return createRoute({
      component:
        index === 0
          ? component
          : () => {
              return <main>{path}</main>
            },
      getParentRoute: () => {
        return rootRoute
      },
      path,
    })
  })
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [url] }),
    routeTree: rootRoute.addChildren(routes),
  })
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')

  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <RelayClientContext value={{ client: null, state: RelayClientState.CONNECTED, transport: null }}>
          <ToastProvider closeLabel="Close">
            <RouterProvider router={router} />
          </ToastProvider>
        </RelayClientContext>
      </QueryClientProvider>,
    )
  })
  await settle(60)
}

async function openLobby(lobby: object, phase = 'Lobby'): Promise<void> {
  transport.setState(LcuPaths.lobby.lobby, lobby)
  transport.mockGameflowPhase(phase)

  if (phase === 'Matchmaking') {
    transport.mockQueueSearch({ isCurrentlyInQueue: true, searchState: 'Searching' })
  }

  await render(LobbyRouteComponent)
}

// Opened from the lobby, which already has it
async function openRoute(Route: () => React.ReactNode, url: string): Promise<void> {
  await render(() => {
    // As the root route does
    useLcuCacheClear()

    const { isSuccess } = useQuery(createLcuQueryOptions(lobbySessionDescriptor, useSharedLCUTransport()))

    return isSuccess ? <Route /> : null
  }, url)
}

function hold(path: string): () => Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()

  holds.set(path, promise)

  return async () => {
    holds.delete(path)
    await act(async () => {
      resolve()
    })
    await settle()
  }
}

async function emit(path: string, content: unknown, status = 200): Promise<void> {
  await act(async () => {
    transport.emitUpdate(path, content, status)
  })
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

  await act(async () => {
    button.click()
  })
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

  await act(async () => {
    button.click()
  })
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

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.stubGlobal('fetch', async () => {
    throw new Error('offline')
  })
  await i18n.changeLanguage('en')
  calls = []
  realTransport = null
  reads = new Map()
  replies = new Map()
  holds = new Map()
  transport = createMockLcuTransport()

  const { request } = transport

  transport.request = async (path, method = 'GET', body = undefined): Promise<LcuResult> => {
    if (method !== 'GET') {
      calls.push({ body, path: `${method} ${path}` })
      await holds.get(`${method} ${path}`)

      return { content: null, status: replies.get(`${method} ${path}`) ?? 200 }
    }

    const count = (reads.get(path) ?? 0) + 1
    const status = replies.get(path)

    reads.set(path, count)
    // As the client had it when asked, however late it comes
    const answer = status === undefined ? await request(path, method, body) : { content: null, status }

    await (holds.get(`GET ${path} #${count}`) ?? holds.get(`GET ${path}`))

    return answer
  }
  useUiStore.setState(initialUiStoreState)
  useRelayStore.setState(useRelayStore.getInitialState())
  useStickyLobbyStore.getState().clearStickyLobby()
})

afterEach(() => {
  act(() => {
    root?.unmount()
  })
  root = null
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
    await act(async () => {
      transport.emitUpdate(LcuPaths.matchmaking.search, null, 404)
      transport.emitUpdate(LcuPaths.gameflow.phase, 'Lobby')
    })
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

    await act(async () => {
      transport.emitUpdate(LcuPaths.lobby.lobby, createSwiftLobby({ memberData: { isPlayerReady: 'true' } }))
    })
    await settle()
    replies.set(`PUT ${READY}`, 500)
    await click(i18n.t('lobby.quickPlay.cancelReady'))
    expect(readAlerts()).toEqual([i18n.t('lobby.errors.cancelReadyFailed')])

    replies.clear()
    await click(i18n.t('lobby.quickPlay.cancelReady'))
    expect(readAlerts()).toEqual([])
    expect(calls.map(({ body }) => {
      return body
    })).toEqual([{ isPlayerReady: 'true' }, { isPlayerReady: 'true' }, { isPlayerReady: null }, { isPlayerReady: null }])
    replies.set(`PUT ${READY}`, 500)
    await click(i18n.t('lobby.quickPlay.cancelReady'))
    expect(readAlerts()).toHaveLength(1)

    // Taken back from the PC: nothing left to say
    await act(async () => {
      transport.emitUpdate(LcuPaths.lobby.lobby, createSwiftLobby({}))
    })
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
    ['Co-op vs. AI Intro', { gameMode: 'SWIFTPLAY', queueId: 870, showPositionSelector: false, showQuickPlaySlotSelection: false }, true],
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
  await openLobby(createCustomLobby({ me: { allowedInviteOthers: false, isLeader: false }, members: [{ ...FRIEND, isLeader: true }] }))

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

  function Recommender() {
    return (
      <RuneRecommender open championId={103} isApplying={false} mapId={12} position="" onApply={() => {}} onOpenChange={() => {}} />
    )
  }

  test("asks for the map's pages without a position, as the client does", async () => {
    transport.setState(RUNES, [PAGE])
    await render(Recommender)

    expect(document.querySelectorAll('[role="radio"]')).toHaveLength(1)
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

  function Panel() {
    return <RunesPanel actionSlot={null} champSelect={useChampSelect()} />
  }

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

  function createSession({ championId = 103, gameId = 1, queueId = 450 } = {}) {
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

  async function openPanel(
    queueId: number,
    gameflow: { gameId?: number; id?: number; mapId?: number; suppressed?: unknown } | null,
  ): Promise<void> {
    transport.setState(LcuPaths.perks.pages, [MINE, PRESET])
    transport.setState(LcuPaths.perks.currentPage, MINE)
    transport.setState(LcuPaths.champSelect.session, createSession({ queueId }))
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

  test('is gone where the client hides its runes, which leaves the editor', async () => {
    await openPanel(2400, { id: 2400, suppressed: true })

    expect(findButton('Recommender')).toBeUndefined()
    expect(findButton('Edit Mine')).toBeDefined()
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
    await click('Recommender')

    expect(document.querySelectorAll('[role="dialog"] [role="radio"]')).toHaveLength(1)
    expect(readAlerts()).toEqual([])
  })

  test("waits for the map instead of asking for Summoner's Rift", async () => {
    const reads: string[] = []
    const { request } = transport

    transport.request = (path, ...rest) => {
      reads.push(path)

      return request(path, ...rest)
    }
    await render(() => {
      return <RuneRecommender open championId={103} isApplying={false} mapId={null} position="" onApply={() => {}} onOpenChange={() => {}} />
    })

    expect(document.querySelector('[role="status"], [aria-label="Loading"], [aria-label="Loading..."]')).not.toBeNull()
    expect(
      reads.filter((path) => {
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
    await act(async () => {
      await queryClient.invalidateQueries()
    })
    await settle()
    expect(readAlerts()).toEqual(['Something went wrong.'])
    expect(document.querySelectorAll('[role="radio"]')).toHaveLength(0)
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
    await act(async () => {
      void queryClient.invalidateQueries()
    })
    await settle()
    expect(findSheetButton('Confirm')?.disabled).toBe(true)

    await release()
    expect(findSheetButton('Confirm')?.disabled).toBe(false)
  })

  async function confirm(): Promise<void> {
    await clickInSheet('Confirm')
  }

  test('writes the page it opened on, makes it the current one, and only then sets the spells', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    const release = hold(USE)
    await confirm()
    expect(readCalls()).toEqual([SAVE, USE])

    await release()
    expect(readCalls()).toEqual([SAVE, USE, SPELLS])
    expect(calls[2]?.body).toEqual({ spell1Id: 4, spell2Id: 32 })
  })

  test("another page made current from the PC doesn't change the one it writes", async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    transport.setState(LcuPaths.perks.currentPage, PRESET)
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['lcu'] })
    })
    await settle()
    await confirm()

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
    await confirm()

    expect(calls).toEqual([])
    expect(document.body.textContent).toContain('Something went wrong.')
  })

  test.each([
    ['the champion changes', createSession({ championId: 22 }), 200],
    ['another game starts', createSession({ gameId: 2 }), 200],
    ['champ select ends', null, 404],
  ])('stops at the page when %s while it saves', async (_name, session, status) => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    const release = hold(SAVE)
    await confirm()
    // No second tap meanwhile
    expect(findSheetButton('Confirm')?.disabled).toBe(true)
    await emit(LcuPaths.champSelect.session, session, status)
    await release()

    expect(readCalls()).toEqual([SAVE])
  })

  const ALL = [SAVE, USE, SPELLS]

  describe.each([
    ['its pages', LcuPaths.perks.pages],
    ['the game', LcuPaths.gameflow.session],
    ['champ select', LcuPaths.champSelect.session],
  ])('while the client is asked for %s', (_name, path) => {
    test.each([
      ['another champion comes', createSession({ championId: 22 }), []],
      ['another game starts', createSession({ gameId: 2 }), []],
      ['nothing changes', createSession(), ALL],
    ])('%s', async (_change, session, sent) => {
      await openPanel(450, { id: 450, suppressed: false })
      await click('Recommender')
      const release = hold(`GET ${path}`)
      await confirm()
      expect(calls).toEqual([])
      await emit(LcuPaths.champSelect.session, session)
      await release()

      expect(readCalls()).toEqual(sent)
    })
  })

  test('a second tap after the client moved on, with no event here, writes no more than the first', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    transport.setState(LcuPaths.champSelect.session, createSession({ championId: 22 }))
    await confirm()
    await confirm()

    expect(calls).toEqual([])
  })

  test("the game's own data failing stops nothing", async () => {
    await openPanel(450, null)
    await click('Recommender')
    await confirm()
    expect(readCalls()).toEqual(ALL)
  })

  test('nor does it failing once open', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    replies.set(LcuPaths.gameflow.session, 500)
    await confirm()
    expect(readCalls()).toEqual(ALL)
  })

  test('says so when the page went through and its spells did not', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    replies.set(SPELLS, 500)
    await confirm()

    expect(readCalls()).toEqual(ALL)
    expect(document.body.textContent).toContain('Something went wrong.')
  })

  test('sets no spells when the page could not be made current, nor for a champion that came meanwhile', async () => {
    await openPanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    replies.set(USE, 500)
    await confirm()
    expect(readCalls()).toEqual([SAVE, USE])

    replies.clear()
    const release = hold(USE)
    await confirm()
    await emit(LcuPaths.champSelect.session, createSession({ championId: 22 }))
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

  function findFriend(name: string): HTMLElement | undefined {
    return [...document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="dialog"] [role="checkbox"]')].find(
      (element) => {
        return (element.getAttribute('aria-label') ?? element.closest('label')?.textContent ?? element.textContent)?.includes(name)
      },
    )
  }

  async function pick(name: string): Promise<void> {
    await act(async () => {
      findFriend(name)?.click()
    })
    await settle()
  }

  test('invites who was picked, and leaves out who already has an invitation', async () => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    expect(findFriend('Caitlyn')).toBeUndefined()
    await pick('Braum')
    await click('Send invites')

    expect(calls).toEqual([{ body: [{ toSummonerId: 2 }], path: INVITE }])
  })

  test.each([
    ['they came in', { members: [{ ...FRIEND, summonerId: 2 }] }],
    ['the client took the permission away', { me: { allowedInviteOthers: false } }],
  ])('has no one to send it to once %s', async (_name, change) => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    await pick('Braum')
    await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(change), ...PARTY })

    expect(findButton('Send invites')?.disabled).toBe(true)
  })

  test.each([
    ['another lobby', { partyId: 'B' }, {}],
    ['a lobby that is full', PARTY, { isLobbyFull: true }],
  ])('sends nothing into %s the phone has not heard of yet', async (_name, party, gameConfig) => {
    const lobby = createCustomLobby()

    await openInvites({ ...lobby, ...PARTY })
    await pick('Braum')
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
      await pick('Braum')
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
    await pick('Braum')
    const release = hold(`GET ${LcuPaths.matchmaking.search}`)
    await click('Send invites')
    transport.setState(LcuPaths.lobby.lobby, { ...createCustomLobby(), partyId: 'B' })
    await release()

    expect(calls).toEqual([])
  })

  test.each([
    ['is sent by Riot ID', PARTY, 1],
    ['is not when the lobby changes while the client looks them up', { partyId: 'B' }, 0],
  ])('an invitation %s', async (_name, party, sent) => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    const lookup = LcuPaths.summoner.summonersByName('Ornn#LAN')
    const { request } = transport

    transport.setState(lookup, { summonerId: 5 })
    transport.request = async (path, method, body): Promise<LcuResult> => {
      if (path === lookup) {
        transport.setState(LcuPaths.lobby.lobby, { ...createCustomLobby(), ...party })
      }

      return request(path, method, body)
    }

    for (const [label, value] of [['Game name', 'Ornn'], ['Tag line', 'LAN']] as const) {
      const input = [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input')].find((element) => {
        return [...(element.labels ?? [])].some(({ textContent }) => {
          return textContent?.includes(label)
        })
      })

      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
        input?.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }

    await click('Send invites')
    expect(calls).toHaveLength(sent)
  })

  test('closes the invitations when the lobby changes', async () => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    await pick('Braum')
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

    test.each(['Pending', 'Requested', 'OnHold', 'Accepted', 'Joined'])('has nothing to send while theirs is %s', async (state) => {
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
    })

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
    ['a restriction came', { canStartActivity: false, restrictions: [{ restrictionCode: 'QPInvalidChampionSelectionRestriction' }] }],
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
    await act(async () => {
      partySwitch?.click()
    })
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

  async function openPicker(part: string): Promise<void> {
    await openRoute(QuickPlayRouteComponent, `/connected/quick-play?option=0&part=${part}&slot=first`)
  }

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
    await openPicker('rune')
    await openPageRecommender()
  }

  async function openPageRecommender(): Promise<void> {
    await act(async () => {
      document.querySelector<HTMLElement>('[role="radio"]')?.click()
    })
    await settle()
    await click('Recommender')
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

  test.each([...CHANGES, ['nothing', LOBBY] as [string, object]])('with %s changed while the client answers', async (name, lobby) => {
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
    await openPicker('spells')
    const exhaust = [...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed="false"]')].find((button) => {
      return button.textContent?.startsWith('Exhaust')
    })

    expect(exhaust).toBeDefined()
    await act(async () => {
      exhaust?.click()
    })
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

async function pressOption(name: string): Promise<void> {
  const option = [...document.querySelectorAll<HTMLElement>('main button, main [role="radio"]')].find((element) => {
    return [element.getAttribute('aria-label'), element.textContent, element.closest('label')?.textContent].some((label) => {
      return label?.startsWith(name)
    })
  })

  if (!option) {
    throw new Error(`Nothing to pick: ${name}`)
  }

  await act(async () => {
    option.click()
  })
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
  { category: 'PvP', description: 'A', gameMode: 'SWIFTPLAY', id: 900, mapId: 11, showPositionSelector: false, showQuickPlaySlotSelection: false },
  { category: 'PvP', description: 'B', gameMode: 'BRAWL', id: 901, mapId: 11, showPositionSelector: true, showQuickPlaySlotSelection: true },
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
      await act(async () => {
        useRelayStore.getState().lose('pc')
      })
      await act(async () => {
        useRelayStore.getState().setConnected()
      })
      await settle()
      expect(reads.get(queues)).toBe(2)
    }

    test.each<[string, number, object, number | undefined, number]>([
      ['says the queue has none', 900, {}, undefined, 0],
      ['says the queue has them', 901, {}, undefined, 1],
      ["still isn't there", 900, {}, 404, 1],
      ['says less than the lobby itself', 900, FLAGS, undefined, 1],
    ])('and it %s', async (_name, queueId, flags, status, sent) => {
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
      await act(async () => {
        reject(new Error('timeout'))
      })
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
  ['spells', 'Exhaust', { spell2: 12 }, { spell1: 3, spell2: 12 }],
  ['champion', 'Annie', { championId: 99 }, { championId: 1 }],
  ['position', 'Jungle', { positionPreference: 'TOP' }, { positionPreference: 'JUNGLE' }],
  ['rune', 'Mine', { championId: 99 }, { championId: 99, perks: expect.stringContaining('8010') }],
])("a Swift Play option's %s, left open", (part, pick, change, saved) => {
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`
  const FIRST = { championId: 103, perks: '', positionPreference: 'MIDDLE', skinId: 103_000, spell1: 4, spell2: 14 }
  const SECOND = { championId: 22, perks: '', positionPreference: 'BOTTOM', skinId: 22_000, spell1: 4, spell2: 7 }

  function createOptions(first: object = {}, me: object = {}) {
    return { ...createSwiftLobby({ playerSlots: [{ ...FIRST, ...first }, SECOND], ...me }), partyId: 'A' }
  }

  async function open(lobby: object = createOptions()): Promise<void> {
    transport.setState(
      LcuPaths.assetServing.summonerSpells,
      ([[4, 'Flash'], [14, 'Ignite'], [3, 'Exhaust'], [12, 'Teleport'], [7, 'Heal'], [11, 'Smite']] as const).map(([id, name]) => {
        return { gameModes: ['SWIFTPLAY'], iconPath: '', id, name, summonerLevel: 1 }
      }),
    )
    transport.setState(LcuPaths.perks.pages, [
      { id: 7, isActive: true, isEditable: true, name: 'Mine', order: 0, primaryStyleId: 8000, selectedPerkIds: [8010], subStyleId: 8400 },
    ])
    ;[480, 900, 901].forEach((queueId) => {
      transport.setState(LcuPaths.champions.queueChampionsMinimal(9, queueId), [
        { id: 1, name: 'Annie', ownership: { owned: true } },
        { id: 99, name: 'Lux', ownership: { owned: true } },
      ])
    })
    transport.setState(LcuPaths.gameQueues.queues, CATALOG)
    transport.setState(LcuPaths.lobby.lobby, lobby)
    await openRoute(QuickPlayRouteComponent, `/connected/quick-play?option=0&part=${part}&slot=first`)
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
    expect(calls).toEqual([{ body: [expect.objectContaining({ ...change, ...saved }), expect.objectContaining(SECOND)], path: SLOTS }])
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

describe('the positions, left open', () => {
  const ROLES = `PUT ${LcuPaths.lobby.localMemberPositionPreferences}`

  function createDraft(me: object = {}, gameConfig: object = {}) {
    return { ...createLobby(gameConfig, { me }), partyId: 'A' }
  }

  async function open(lobby: object = createDraft()): Promise<void> {
    transport.setState(LcuPaths.gameQueues.queues, CATALOG)
    transport.setState(LcuPaths.lobby.lobby, lobby)
    transport.mockGameflowPhase('Lobby')
    await openRoute(SelectPositionRouteComponent, '/connected/select-position?slot=first')
    await pressOption('Top')
    await pressOption('Middle')
  }

  testPicker(
    open,
    async () => {},
    (queueId, flags) => {
      return createDraft({}, { queueId, ...flags })
    },
  )

  test('are saved, and it goes to the lobby even if their event comes first', async () => {
    await open()
    const release = hold(ROLES)
    await click('Confirm')
    expect(calls).toEqual([{ body: expect.objectContaining({ firstPreference: 'TOP', secondPreference: 'MIDDLE' }), path: ROLES }])
    await emit(LcuPaths.lobby.lobby, createDraft({ firstPositionPreference: 'TOP', secondPositionPreference: 'MIDDLE' }))
    await release()
    expect(readScreen()).toBe('/connected/lobby')
    expect(calls).toHaveLength(1)
  })

  test.each(HOW)('are not over ones changed from the PC, heard of %s', async (how) => {
    await open()
    await changeFromPc(createDraft({ firstPositionPreference: 'BOTTOM', secondPositionPreference: 'UTILITY' }), how)

    if (how === 'when asked again') {
      await click('Confirm')
      await settle(100)
      expect(calls).toEqual([])
      expect(readAlerts()).toHaveLength(1)
    }

    await pressOption('Jungle')
    await click('Confirm')
    expect(calls).toEqual([{ body: expect.objectContaining({ firstPreference: 'JUNGLE', secondPreference: 'UTILITY' }), path: ROLES }])
  })

  describe.each(HOW)('with the queue changed from the PC, heard of %s', (how) => {
    test.each([
      ['ARAM', { gameMode: 'ARAM', mapId: 12, queueId: 450 }],
      ['Co-op vs. AI', { gameMode: 'SWIFTPLAY', queueId: 870, showPositionSelector: false, showQuickPlaySlotSelection: false }],
      ['Swift Play', { gameMode: 'SWIFTPLAY', queueId: 480, showQuickPlaySlotSelection: true }],
      ['a queue whose catalog says it has none', { gameMode: 'CLASSIC', queueId: 900 }],
    ])('to %s, it goes back to the lobby and writes nothing', async (_name, gameConfig) => {
      await open()
      await changeFromPc(createDraft({}, gameConfig), how)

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
      await open()
      await changeFromPc(createDraft({}, gameConfig), how)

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

  test('champ select has its own way out', async () => {
    await open()
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await emit(LcuPaths.lobby.lobby, null, 404)
    expect(readScreen()).not.toBe('/connected/lobby')
  })
})

describe('over the real transport, whose first read of what it observes comes late', () => {
  function connectRealTransport(): void {
    const client = new MockRelayClient()
    const { emitUpdate, request } = transport

    client.send = async (payload) => {
      const [opcode, id, path, method, body] = JSON.parse(payload)

      if (opcode === MobileOpcode.REQUEST) {
        void request(path, method, body).then(({ content, status }) => {
          client.emitData([MobileOpcode.RESPONSE, id, status, content])
        })
      }
    }
    transport.emitUpdate = (path, content, status = 200) => {
      emitUpdate(path, content, status)
      client.emitData([MobileOpcode.UPDATE, path, status, content])
    }
    realTransport = new LcuTransport(client)
  }

  const PARTY = { partyId: 'A' }
  const CUSTOM = { ...createCustomLobby(), ...PARTY }
  const SWIFT = createSwiftLobby({ isLeader: true })
  const SWIFT_LOBBY = { ...SWIFT, members: [SWIFT.localMember, { ...FRIEND, memberData: { isPlayerReady: 'true' } }], ...PARTY }
  const PENALTY = { errors: [{ errorType: 'QUEUE_DODGER', penaltyTimeRemaining: 90 }], searchState: 'Canceled' }
  const PAGE = { id: 7, isActive: true, isEditable: true, name: 'Mine', order: 0, primaryStyleId: 8000, selectedPerkIds: [8010], subStyleId: 8400 }
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`
  const RUNES_SENT = [`PUT ${LcuPaths.perks.page(7)}`, `PUT ${LcuPaths.perks.currentPage}`, `PATCH ${LcuPaths.champSelect.mySelection}`]

  function createSession(championId: number) {
    return {
      actions: [],
      benchEnabled: true,
      gameId: 1,
      localPlayerCellId: 0,
      myTeam: [{ assignedPosition: '', cellId: 0, championId, summonerId: 9 }],
      queueId: 450,
      theirTeam: [],
      timer: { adjustedTimeLeftInPhase: 30_000, phase: 'FINALIZATION', totalTimeInPhase: 30_000 },
    }
  }

  function createGameflow(suppressRunesMasteriesPerks: boolean) {
    return { gameData: { gameId: 1, queue: { id: 450 } }, map: { id: 12, properties: { suppressRunesMasteriesPerks } } }
  }

  async function openRunes(): Promise<void> {
    transport.setState(LcuPaths.perks.pages, [PAGE])
    transport.setState(LcuPaths.perks.currentPage, PAGE)
    transport.setState(LcuPaths.champSelect.session, createSession(103))
    transport.setState(LcuPaths.gameflow.session, createGameflow(false))
    transport.setState(RUNES, [
      { keystone: { id: 8010 }, perks: [{ id: 8010 }], primaryPerkStyleId: 8000, secondaryPerkStyleId: 8400, summonerSpellIds: [4, 32] },
    ])
    await render(() => {
      return <RunesPanel actionSlot={null} champSelect={useChampSelect()} />
    })
    await click('Recommender')
  }

  async function pickBraum(): Promise<void> {
    await click('Invite Player')
    await act(async () => {
      ;[...document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="dialog"] [role="checkbox"]')]
        .find((element) => {
          return (element.getAttribute('aria-label') ?? element.closest('label')?.textContent ?? element.textContent)?.includes('Braum')
        })
        ?.click()
    })
    await settle()
  }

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
        await pickBraum()
      },
      path: LcuPaths.lobby.lobby,
      press: () => {
        return click('Send invites')
      },
      reopen: pickBraum,
      sent: [`POST ${LcuPaths.lobby.invitations}`],
    },
    {
      changed: { ...SWIFT_LOBBY, partyId: 'B' },
      name: "a Swift Play option's position, in another lobby",
      open: async () => {
        transport.setState(LcuPaths.lobby.lobby, SWIFT_LOBBY)
        await openRoute(QuickPlayRouteComponent, '/connected/quick-play?option=0&part=position&slot=first')
        await pressOption('Jungle')
      },
      path: LcuPaths.lobby.lobby,
      press: () => {
        return click('Confirm')
      },
      sent: [SLOTS],
    },
    { ...SEARCH_FLOW, changed: { ...SWIFT_LOBBY, partyId: 'B' }, name: 'a search, in another lobby', path: LcuPaths.lobby.lobby, readLast: 4 },
    {
      ...SEARCH_FLOW,
      changed: { ...SWIFT_LOBBY, canStartActivity: false },
      name: 'a search, in a lobby that can no longer start one',
      path: LcuPaths.lobby.lobby,
      readLast: 4,
    },
    { ...SEARCH_FLOW, changed: PENALTY, name: 'a search, after a penalty', read: 3, path: LcuPaths.matchmaking.search },
    { ...RUNES_FLOW, changed: createSession(22), name: 'a rune page, for another champion', path: LcuPaths.champSelect.session },
    { ...RUNES_FLOW, changed: createGameflow(true), name: 'a rune page, once the map hides runes', path: LcuPaths.gameflow.session },
  ]

  describe.each(FLOWS)('$name', ({ changed, open, path, press, read = 2, reopen = async () => {}, readLast = read + 1, sent, sentFirst = [] }) => {
    // Resolves with what lets the first read of the observer go
    async function openHeld(): Promise<() => Promise<void>> {
      connectRealTransport()
      const release = hold(`GET ${path} #${read}`)
      await open()
      expect(reads.get(path)).toBe(read)

      return release
    }

    // Nobody says whether the answer or the event is the newer one
    async function readOriginal(): Promise<object> {
      const { content } = await transport.request(path)

      reads.set(path, read)

      return { ...(content as object) }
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

    test.each(['while it is asked again', 'before', 'never'])('goes through when nothing changed, with that read %s', async (when) => {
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
    })
  })
})
