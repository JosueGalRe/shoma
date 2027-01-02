import { type JSX } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { i18n } from '@/i18n'
import { QuickPlayScreen } from '@/screens/quick-play/quick-play-screen'
import { SelectPositionScreen } from '@/screens/select-position/select-position-screen'

import {
  click,
  createCustomLobby,
  createLobby,
  createSwiftLobby,
  emit,
  findButton,
  FRIEND,
  getActiveTransport,
  hold,
  lobbyHarness,
  openLobby,
  openScreen,
  readAlerts,
  readCalls,
  readToastFoot,
  READY,
  SEARCH,
  settle,
  setupLobbyHarness,
} from '../helpers/lobby-harness'

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return () => {
        return getActiveTransport()
      }
    },
  }
})

setupLobbyHarness()

describe('what the client rejects says so beside its button, which tries again', () => {
  test.each(['en', 'es'])('quitting the queue (%s)', async (language) => {
    await i18n.changeLanguage(language)
    await openLobby(createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }), 'Matchmaking')
    lobbyHarness.replies.set(`DELETE ${SEARCH}`, 500)
    await click(i18n.t('queue.quit'))
    expect(readAlerts()).toEqual([i18n.t('lobby.errors.leaveQueueFailed')])

    lobbyHarness.replies.clear()
    await click(i18n.t('queue.quit'))
    expect(readAlerts()).toEqual([])
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`, `DELETE ${SEARCH}`])
  })

  test('the message goes once the search ends some other way', async () => {
    await openLobby(createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }), 'Matchmaking')
    lobbyHarness.replies.set(`DELETE ${SEARCH}`, 500)
    await click('Quit')
    lobbyHarness.transport.emitUpdate(LcuPaths.matchmaking.search, null, 404)
    lobbyHarness.transport.emitUpdate(LcuPaths.gameflow.phase, 'Lobby')
    await settle()

    expect(findButton('Quit')).toBeUndefined()
    expect(readAlerts()).toEqual([])
  })

  test.each(['en', 'es'])("Swift Play's ready, and taking it back (%s)", async (language) => {
    await i18n.changeLanguage(language)
    lobbyHarness.replies.set(`PUT ${READY}`, 500)
    await openLobby(createSwiftLobby({}))
    await click(i18n.t('lobby.quickPlay.ready'))
    expect(readAlerts()).toEqual([i18n.t('lobby.errors.readyFailed')])

    lobbyHarness.replies.clear()
    await click(i18n.t('lobby.quickPlay.ready'))
    expect(readAlerts()).toEqual([])

    lobbyHarness.transport.emitUpdate(LcuPaths.lobby.lobby, createSwiftLobby({ memberData: { isPlayerReady: 'true' } }))
    await settle()
    lobbyHarness.replies.set(`PUT ${READY}`, 500)
    await click(i18n.t('lobby.quickPlay.cancelReady'))
    expect(readAlerts()).toEqual([i18n.t('lobby.errors.cancelReadyFailed')])

    lobbyHarness.replies.clear()
    await click(i18n.t('lobby.quickPlay.cancelReady'))
    expect(readAlerts()).toEqual([])

    expect(
      lobbyHarness.calls.map(({ body }) => {
        return body
      }),
    ).toEqual([{ isPlayerReady: 'true' }, { isPlayerReady: 'true' }, { isPlayerReady: null }, { isPlayerReady: null }])

    lobbyHarness.replies.set(`PUT ${READY}`, 500)
    await click(i18n.t('lobby.quickPlay.cancelReady'))
    expect(readAlerts()).toHaveLength(1)

    // Taken back from the PC: nothing left to say
    lobbyHarness.transport.emitUpdate(LcuPaths.lobby.lobby, createSwiftLobby({}))
    await settle()
    expect(readAlerts()).toEqual([])
  })

  test.each(['en', 'es'])('leaving the end of the match (%s)', async (language) => {
    await i18n.changeLanguage(language)
    lobbyHarness.replies.set(`POST ${LcuPaths.endOfGame.dismissStats}`, 500)
    await openLobby(createLobby({}), 'EndOfGame')
    await click(i18n.t('common.back'))
    expect(readAlerts()).toEqual([i18n.t('lobby.errors.leaveMatchFailed')])

    lobbyHarness.replies.clear()
    await click(i18n.t('common.back'))
    expect(readAlerts()).toEqual([])
    expect(lobbyHarness.calls).toHaveLength(2)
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
    lobbyHarness.transport.setState(LcuPaths.gameQueues.queues, [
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
    lobbyHarness.replies.set(`POST ${LcuPaths.endOfGame.dismissStats}`, 500)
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
    lobbyHarness.replies.set(`DELETE ${SEARCH}`, 500)

    const release = hold(`DELETE ${SEARCH}`)

    await click('Quit')
    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await emit(LcuPaths.matchmaking.search, null, 404)
    await release()

    expect(readAlerts()).toEqual([])
  })

  test("of a ready that came from the PC doesn't come back when it is taken back", async () => {
    lobbyHarness.replies.set(`PUT ${READY}`, 500)
    await openLobby(createSwiftLobby({}))
    await click('Ready')
    expect(readAlerts()).toHaveLength(1)

    await emit(LcuPaths.lobby.lobby, createSwiftLobby({ memberData: { isPlayerReady: 'true' } }))
    expect(readAlerts()).toEqual([])
    await emit(LcuPaths.lobby.lobby, createSwiftLobby({}))
    expect(readAlerts()).toEqual([])
  })

  test('of a ready in a queue that is no longer Swift Play says nothing', async () => {
    lobbyHarness.replies.set(`PUT ${READY}`, 500)
    await openLobby(createSwiftLobby({}))

    const release = hold(`PUT ${READY}`)

    await click('Ready')
    await emit(LcuPaths.lobby.lobby, createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }))
    await release()

    expect(readAlerts()).toEqual([])
  })

  test.each([
    { change: 'party', partyId: 'B', queueId: 480, summonerId: 9 },
    { change: 'account', partyId: 'A', queueId: 480, summonerId: 10 },
    { change: 'queue', partyId: 'A', queueId: 481, summonerId: 9 },
  ] as const)('Quit leaves a replacement Swift Play $change ready', async ({ partyId, queueId, summonerId }) => {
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
    lobbyHarness.replies.set(`DELETE ${SEARCH}`, 500)
    await click('Quit')
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`])
    expect(readAlerts()).toEqual(['Failed to leave the queue.'])

    lobbyHarness.replies.clear()

    const release = hold(`DELETE ${SEARCH}`)

    await click('Quit')
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`, `DELETE ${SEARCH}`])
    await release()
    expect(readCalls()).toEqual([`DELETE ${SEARCH}`, `DELETE ${SEARCH}`, `PUT ${READY}`])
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
    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, lobby)
    await openScreen(Screen, url)
    expect(findButton('Confirm')).toBeDefined()
    expect(readToastFoot()).toBe('80px')
  })
})
