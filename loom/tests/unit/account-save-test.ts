import { LcuPaths, type LcuResult } from '@shoma/protocol-contract'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { EMOTE_SLOTS } from '@/core/lcu/parsers/cosmetics'
import {
  champSelectSessionDescriptor,
  COMPANION_SELECTION_PATH,
  companionInventoryDescriptor,
  companionPickerDescriptor,
  currentSummonerDescriptor,
  disabledCompanionsDescriptor,
  emoteButtonDescriptor,
  emoteCatalogDescriptor,
  emotePanelDescriptor,
  followLcu,
  gameflowPhaseDescriptor,
  gameflowSessionDescriptor,
} from '@/core/lcu/queries'
import { withSimCompanion } from '@/sim/sim-cosmetics'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

import {
  type CompanionDecision,
  type EmoteDecision,
  emoteLoadoutDescriptor,
  type FollowedCompanions,
  type FollowedEmotes,
  type FollowedPlace,
  saveCompanion,
  saveEmotes,
} from '@/features/champ-select/account-save'
import { contradictsQueue } from '@/features/champ-select/loadout-access'

import type { LcuTransport } from '@/core/relay/lcu-transport'

const ACCOUNT = LcuPaths.loadouts.account
const SAVE = `PATCH ${LcuPaths.loadouts.loadout('account')}`
const TAKE = `PUT ${COMPANION_SELECTION_PATH}`
const LEAVE = `DELETE ${COMPANION_SELECTION_PATH}`
const TARGET = { cellId: 0, gameId: 1, gameMode: 'ARAM', puuid: 'me', queueId: 450, summonerId: 42 }
const SESSION = {
  actions: [],
  gameId: 1,
  localPlayerCellId: 0,
  myTeam: [{ cellId: 0, championId: 103, puuid: 'me', summonerId: 42 }],
  queueId: 450,
  theirTeam: [],
  timer: { phase: 'FINALIZATION' },
}

const GAME = { gameData: { gameId: 1, queue: { gameMode: 'ARAM', id: 450 } } }

let transport: MockLcuTransport
let reconnectListeners: (() => void)[]
let followedEmotes: FollowedEmotes
let place: FollowedPlace
let followedCompanions: FollowedCompanions
let screen: AbortController
let target: EmoteDecision['target']
let slots: Record<string, unknown>
let calls: { body: unknown; path: string }[]
// What the client does with a write, besides answering
let write: (path: string, body: unknown) => Promise<number>
// Before each read is answered, with what the client had when asked
let onAnswer: (path: string, count: number) => void

function readSlots(changes: Record<string, number> = {}) {
  return {
    ...slots,
    ...Object.fromEntries(
      Object.entries(changes).map(([slot, itemId]) => {
        return [slot, { inventoryType: 'EMOTE', itemId }]
      }),
    ),
  }
}

function loadout(changes: Record<string, number> = {}, id = 'account') {
  return [{ id, loadout: readSlots(changes), scope: 'ACCOUNT' }]
}

async function settleSave<T>(task: Promise<T>): Promise<T> {
  let isSettled = false
  const tracked = task.then(
    (value) => {
      isSettled = true

      return { ok: true as const, value }
    },
    (error: unknown) => {
      isSettled = true

      return { error, ok: false as const }
    },
  )

  for (let idleTicks = 0; idleTicks < 1000; idleTicks += 1) {
    if (isSettled) {
      break
    }

    if (vi.getTimerCount() > 0) {
      idleTicks = 0
      await vi.advanceTimersToNextTimerAsync()
    } else {
      await Promise.resolve()
    }
  }

  if (!isSettled) {
    throw new Error('Timed out waiting for save to settle with fake timers')
  }

  const outcome = await tracked

  if (!outcome.ok) {
    throw outcome.error
  }

  return outcome.value
}

function emotes(
  changes: EmoteDecision['changes'] = [{ from: 1, slot: 'EMOTES_WHEEL_CENTER', to: 50 }],
  to: EmoteDecision['target'] = target,
) {
  return settleSave(
    saveEmotes({ changes, loadoutId: 'account', target: to }, followedEmotes, {
      onRead,
      place,
      signal: screen.signal,
      transport: transport as unknown as LcuTransport,
    }),
  )
}

function companion(to: number, changes: Partial<CompanionDecision> = {}) {
  return settleSave(
    saveCompanion({ from: 102, target, to, ...changes }, followedCompanions, {
      onRead,
      place,
      signal: screen.signal,
      transport: transport as unknown as LcuTransport,
    }),
  )
}

const onRead = vi.fn()

function readShown(path: string): unknown {
  return onRead.mock.calls.findLast(([descriptor]) => {
    return descriptor.path === path
  })?.[1]
}

beforeEach(() => {
  vi.useFakeTimers()
  onRead.mockClear()
  target = TARGET
  calls = []
  onAnswer = () => {}

  slots = {
    ...Object.fromEntries(
      EMOTE_SLOTS.map((slot, index) => {
        return [slot, { inventoryType: 'EMOTE', itemId: index + 1 }]
      }),
    ),
    COMPANION_SLOT: { itemId: 77 },
    NEXUS_FINISHER_SLOT: { itemId: 88 },
    WARD_SKIN_SLOT: { itemId: 3 },
  }

  transport = createMockLcuTransport({
    [ACCOUNT]: loadout(),
    [LcuPaths.champSelect.session]: SESSION,
    [LcuPaths.gameflow.phase]: 'ChampSelect',
    [LcuPaths.gameflow.session]: GAME,
    [LcuPaths.summoner.currentSummoner]: { puuid: 'me', summonerId: 42 },
    [companionPickerDescriptor.path]: true,
    [disabledCompanionsDescriptor.path]: { 450: { contentIds: ['sim-companion-122'] } },
    [emoteButtonDescriptor.path]: true,
    [emoteCatalogDescriptor.path]: [
      { itemId: 50, name: 'New', ownershipType: 'OWNED' },
      { itemId: 51, name: 'Store' },
    ],
    [emotePanelDescriptor.path]: 'true',
  })

  transport.setState(companionInventoryDescriptor.path, withSimCompanion(102))

  reconnectListeners = []

  transport.onReconnect = (listener) => {
    reconnectListeners.push(listener)

    return () => {}
  }

  screen = new AbortController()

  // As the screen does from when it shows them
  const client = transport as unknown as LcuTransport

  followedEmotes = { catalog: followLcu(emoteCatalogDescriptor, client), loadout: followLcu(emoteLoadoutDescriptor, client) }

  const told = {
    game: followLcu(gameflowSessionDescriptor, client),
    phase: followLcu(gameflowPhaseDescriptor, client),
    session: followLcu(champSelectSessionDescriptor, client),
    summoner: followLcu(currentSummonerDescriptor, client),
  }

  place = told

  followedCompanions = {
    disabled: followLcu(disabledCompanionsDescriptor, client),
    inventory: followLcu(companionInventoryDescriptor, client),
  }

  for (const followed of [...Object.values(followedEmotes), ...Object.values(followedCompanions), ...Object.values(told)]) {
    followed.follow()
  }

  // The client as it is: what it's sent merges with what it has
  write = async (path, body) => {
    if (path === SAVE) {
      const { loadout: sent } = body as { loadout: Record<string, unknown> }

      transport.emitUpdate(ACCOUNT, [{ id: 'account', loadout: { ...slots, ...sent }, scope: 'ACCOUNT' }])
    } else {
      transport.setState(companionInventoryDescriptor.path, withSimCompanion(path === LEAVE ? 0 : body))
    }

    return 204
  }

  const { request } = transport
  const counts = new Map<string, number>()

  transport.request = async (path, method = 'GET', body = undefined): Promise<LcuResult> => {
    if (method !== 'GET') {
      calls.push({ body, path: `${method} ${path}` })

      return { content: null, status: await write(`${method} ${path}`, body) }
    }

    const count = (counts.get(path) ?? 0) + 1
    const answer = await request(path, method)

    counts.set(path, count)
    onAnswer(path, count)

    return answer
  }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('emotes', () => {
  test('go all 13 at once, those not changed as they are, and nothing else of the loadout', async () => {
    expect(await emotes()).toBe('saved')

    const sent = (calls[0]?.body as { loadout: Record<string, unknown> }).loadout

    expect(calls).toHaveLength(1)
    expect(Object.keys(sent).toSorted()).toEqual([...EMOTE_SLOTS].toSorted())
    expect(sent.EMOTES_WHEEL_CENTER).toEqual({ inventoryType: 'EMOTE', itemId: 50 })
    expect(sent.EMOTES_VICTORY).toEqual({ inventoryType: 'EMOTE', itemId: 13 })
  })

  test('are taken off with -1, without asking for the catalog', async () => {
    transport.setState(emoteCatalogDescriptor.path, null, 500)

    expect(await emotes([{ from: 13, slot: 'EMOTES_VICTORY', to: -1 }])).toBe('saved')
    expect(calls[0]?.body).toMatchObject({ loadout: { EMOTES_VICTORY: { itemId: -1 } } })
  })

  test('keep what the PC changed in another slot while it was read', async () => {
    onAnswer = (path, count) => {
      if (path === ACCOUNT && count === 1) {
        slots = readSlots({ EMOTES_ACE: 60 })
        transport.emitUpdate(ACCOUNT, loadout())
      }
    }

    expect(await emotes()).toBe('saved')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.body).toMatchObject({ loadout: { EMOTES_ACE: { itemId: 60 }, EMOTES_WHEEL_CENTER: { itemId: 50 } } })
  })

  test('are not sent over what the PC put in the same slot while it was read', async () => {
    onAnswer = (path, count) => {
      if (path === ACCOUNT && count === 1) {
        transport.emitUpdate(ACCOUNT, loadout({ EMOTES_WHEEL_CENTER: 60 }))
      }
    }

    expect(await emotes()).toBe('changed')
    expect(calls).toEqual([])
    expect(readShown(ACCOUNT)).toMatchObject({ emotes: { EMOTES_WHEEL_CENTER: 60 } })
  })

  test('are not sent when the client still answers the old ones after telling of new ones', async () => {
    onAnswer = (path, count) => {
      if (path === ACCOUNT && count === 1) {
        transport.emitUpdate(ACCOUNT, loadout({ EMOTES_ACE: 60 }))
        transport.setState(ACCOUNT, loadout())
      }
    }

    expect(await emotes()).toBe('changed')
    expect(calls).toEqual([])
    expect(readShown(ACCOUNT)).toMatchObject({ emotes: { EMOTES_ACE: 60 } })
  })

  test("show what was read after the PC's last change, not that change", async () => {
    write = async () => {
      transport.setState(ACCOUNT, loadout({ EMOTES_ACE: 60, EMOTES_WHEEL_CENTER: 50 }))

      return 204
    }

    onAnswer = (path, count) => {
      if (path === ACCOUNT && count === 1) {
        transport.emitUpdate(ACCOUNT, loadout({ EMOTES_ACE: 60 }))
      }
    }

    expect(await emotes()).toBe('saved')
    expect(readShown(ACCOUNT)).toMatchObject({ emotes: { EMOTES_WHEEL_CENTER: 50 } })
  })

  test.each([
    ['another account came in', LcuPaths.summoner.currentSummoner, { puuid: 'other' }, 200, 'closed'],
    ['nobody says whose account it is', LcuPaths.summoner.currentSummoner, null, 500, 'failed'],
    ['another game started', LcuPaths.champSelect.session, { ...SESSION, gameId: 2 }, 200, 'closed'],
    ['champ select ended', LcuPaths.champSelect.session, null, 404, 'closed'],
    ['the game is starting', LcuPaths.champSelect.session, { ...SESSION, timer: { phase: 'GAME_STARTING' } }, 200, 'closed'],
    ['the client turned them off', emotePanelDescriptor.path, false, 200, 'closed'],
    ['the client does not have the switch', emoteButtonDescriptor.path, null, 404, 'closed'],
    ['the switch cannot be read', emoteButtonDescriptor.path, null, 500, 'failed'],
    ['the catalog cannot be read', emoteCatalogDescriptor.path, null, 500, 'failed'],
    ['the emote is only in the store', emoteCatalogDescriptor.path, [{ itemId: 50, name: 'New' }], 200, 'unavailable'],
    ['the loadout does not come', ACCOUNT, null, 500, 'failed'],
    ['the account has no loadout', ACCOUNT, [], 200, 'failed'],
    ['a slot does not come', ACCOUNT, [{ id: 'account', loadout: { EMOTES_ACE: { itemId: 1 } } }], 200, 'failed'],
  ])('are not sent when %s', async (_name, path, content, status, expected) => {
    transport.setState(path, content, status)

    expect(await emotes()).toBe(expected)
    expect(calls).toEqual([])
  })

  test('are not sent to another loadout', async () => {
    transport.setState(ACCOUNT, loadout({}, 'other'))

    expect(await emotes()).toBe('changed')
    expect(calls).toEqual([])
  })

  test('are not sent when the game changes while they are read', async () => {
    onAnswer = (path) => {
      if (path === emoteCatalogDescriptor.path) {
        transport.emitUpdate(LcuPaths.champSelect.session, { ...SESSION, gameId: 2 })
        transport.setState(LcuPaths.champSelect.session, SESSION)
      }
    }

    expect(await emotes()).toBe('closed')
    expect(calls).toEqual([])
  })

  test('are saved if the client took them and its answer was lost, and are not sent again', async () => {
    const take = write

    write = async (path, body) => {
      await take(path, body)
      throw new Error('timeout')
    }

    expect(await emotes()).toBe('saved')
    expect(await emotes()).toBe('saved')
    expect(calls).toHaveLength(1)
  })

  test.each([
    [500, 'refused'],
    [204, 'unsure'],
  ])('are not saved by a %i the client does not show', async (status, expected) => {
    write = async () => {
      return status
    }

    expect(await emotes()).toBe(expected)
    expect(calls).toHaveLength(1)
  })

  test('are unsure when the client cannot be asked after', async () => {
    write = async () => {
      transport.setState(ACCOUNT, null, 500)

      return 500
    }

    expect(await emotes()).toBe('unsure')
  })
})

describe('companions', () => {
  test('are taken with their bare number, and none with a DELETE without a body', async () => {
    expect(await companion(111)).toBe('saved')
    expect(await companion(0, { from: 111 })).toBe('saved')

    expect(calls).toEqual([
      { body: 111, path: TAKE },
      { body: undefined, path: LEAVE },
    ])
  })

  test.each([
    [
      'the queue leaves it out',
      122,
      disabledCompanionsDescriptor.path,
      { 450: { contentIds: ['sim-companion-122'] } },
      200,
      'unavailable',
    ],
    ["it isn't the player's", 123, companionPickerDescriptor.path, true, 200, 'unavailable'],
    ['what the queue leaves out is unknown', 111, disabledCompanionsDescriptor.path, { 450: {} }, 200, 'failed'],
    ['the client has no picker', 111, companionPickerDescriptor.path, null, 404, 'closed'],
    ['the PC took another', 111, companionInventoryDescriptor.path, withSimCompanion(121), 200, 'changed'],
    ['the inventory does not come', 111, companionInventoryDescriptor.path, null, 500, 'failed'],
  ])('are not sent when %s', async (_name, to, path, content, status, expected) => {
    transport.setState(path, content, status)

    expect(await companion(to)).toBe(expected)
    expect(calls).toEqual([])
  })

  test.each([
    ['the queue leaves none out', { 450: { contentIds: ['NONE_OPTION'] } }, 200, 'unavailable'],
    ['what the queue leaves out does not come', null, 500, 'failed'],
    ['what the queue leaves out is missing', null, 404, 'failed'],
  ])('are not left when %s', async (_name, content, status, expected) => {
    transport.setState(disabledCompanionsDescriptor.path, content, status)

    expect(await companion(0)).toBe(expected)
    expect(calls).toEqual([])
  })

  test('are left where the queue only leaves others out', async () => {
    expect(await companion(0)).toBe('saved')
    expect(calls).toEqual([{ body: undefined, path: LEAVE }])
  })

  // The level picked, as the PC says it now
  function withLevel(changes: Record<string, unknown>): unknown {
    return JSON.parse(
      JSON.stringify(withSimCompanion(102), (_key, value) => {
        return value?.itemId === 111 ? { ...value, ...changes } : value
      }),
    )
  }

  test.each([
    ['is not owned anymore, told before', { owned: false }, 0],
    ['is not owned anymore, told while it was read', { owned: false }, 1],
    ['is another content, told before', { contentId: 'sim-companion-122' }, 0],
    ['is another content, told while it was read', { contentId: 'sim-companion-122' }, 1],
  ])('are not sent when the level %s, whatever an old answer says', async (_name, changes, toldAt) => {
    const { path } = companionInventoryDescriptor

    function tell() {
      transport.emitUpdate(path, withLevel(changes))
      transport.setState(path, withSimCompanion(102))
    }

    if (toldAt === 0) {
      tell()
    }

    onAnswer = (read, count) => {
      if (read === path && count === toldAt) {
        tell()
      }
    }

    expect(await companion(111)).toBe('changed')
    expect(calls).toEqual([])
  })

  test('are not sent when the queue leaves them out while the rest is read', async () => {
    onAnswer = (path) => {
      if (path === companionInventoryDescriptor.path) {
        transport.emitUpdate(disabledCompanionsDescriptor.path, { 450: { contentIds: ['sim-companion-111'] } })
      }
    }

    expect(await companion(111)).toBe('unavailable')
    expect(calls).toEqual([])
  })

  test('are not sent over the one the PC took while they were read', async () => {
    onAnswer = (path, count) => {
      if (path === companionInventoryDescriptor.path && count === 1) {
        transport.emitUpdate(path, withSimCompanion(121))
      }
    }

    expect(await companion(111)).toBe('changed')
    expect(calls).toEqual([])
  })
})

function reconnect() {
  for (const listener of reconnectListeners) {
    listener()
  }
}

function withLostLevel() {
  const inventory = structuredClone(withSimCompanion(102))

  return JSON.parse(JSON.stringify(inventory), (_key, value) => {
    return value?.itemId === 111 ? { ...value, owned: false, ownershipType: undefined } : value
  })
}

describe('what the client told before SAVE', () => {
  function tell(changes: Record<string, number>, answered: Record<string, number> = {}) {
    transport.emitUpdate(ACCOUNT, loadout(changes))
    transport.setState(ACCOUNT, loadout(answered))
  }

  test.each([
    ['the same slot', { EMOTES_WHEEL_CENTER: 60 }],
    ['another slot', { EMOTES_ACE: 60 }],
  ])('stops an old answer about %s, however many times it is asked', async (_name, changes) => {
    tell(changes)

    expect(await emotes()).toBe('changed')
    expect(await emotes()).toBe('changed')
    expect(calls).toEqual([])
    expect(readShown(ACCOUNT)).toMatchObject({ emotes: changes })
  })

  test('goes with the write once the client answers the same', async () => {
    slots = readSlots({ EMOTES_ACE: 60 })
    transport.emitUpdate(ACCOUNT, loadout())

    expect(await emotes()).toBe('saved')
    expect(calls[0]?.body).toMatchObject({ loadout: { EMOTES_ACE: { itemId: 60 }, EMOTES_WHEEL_CENTER: { itemId: 50 } } })
  })

  test('is not undone by reconnecting nor by insisting, only by another update or an answer that agrees', async () => {
    tell({ EMOTES_ACE: 60 })
    reconnect()

    for (const _attempt of [1, 2, 3]) {
      expect(await emotes()).toBe('changed')
      expect(readShown(ACCOUNT)).toMatchObject({ emotes: { EMOTES_ACE: 60 } })
    }

    expect(calls).toEqual([])

    slots = readSlots({ EMOTES_ACE: 60 })
    transport.setState(ACCOUNT, loadout())
    expect(await emotes()).toBe('saved')
    expect(calls[0]?.body).toMatchObject({ loadout: { EMOTES_ACE: { itemId: 60 } } })

    slots = readSlots({ EMOTES_ACE: 61, EMOTES_WHEEL_CENTER: 1 })
    tell({})
    expect(await emotes()).toBe('saved')
    expect(calls[1]?.body).toMatchObject({ loadout: { EMOTES_ACE: { itemId: 61 } } })
  })

  test('counts as any other answer after reconnecting with nothing told before', async () => {
    slots = readSlots({ EMOTES_ACE: 61 })
    transport.setState(ACCOUNT, loadout())
    reconnect()

    expect(await emotes()).toBe('saved')
    expect(calls[0]?.body).toMatchObject({ loadout: { EMOTES_ACE: { itemId: 61 } } })
  })

  test.each([
    ['the level was lost', companionInventoryDescriptor.path, withLostLevel(), withSimCompanion(102), 111],
    ['the queue left none out', disabledCompanionsDescriptor.path, { 450: { contentIds: ['NONE_OPTION'] } }, {}, 0],
  ])('that %s stays through a reconnection too', async (_name, path, told, answered, to) => {
    transport.emitUpdate(path, told)
    transport.setState(path, answered)
    reconnect()

    for (const _attempt of [1, 2, 3]) {
      expect(['changed', 'unavailable']).toContain(await companion(to))
    }

    expect(calls).toEqual([])
    transport.emitUpdate(path, answered)
    expect(await companion(to)).toBe('saved')
    expect(calls).toHaveLength(1)
  })

  test('that an emote was lost stays through a reconnection too', async () => {
    const { path } = emoteCatalogDescriptor
    const owned = [{ itemId: 50, name: 'New', ownershipType: 'OWNED' }]

    transport.emitUpdate(path, [{ itemId: 50, name: 'New' }])
    transport.setState(path, owned)
    reconnect()
    expect(await emotes()).toBe('unavailable')
    expect(await emotes()).toBe('unavailable')
    expect(calls).toEqual([])

    transport.emitUpdate(path, owned)
    expect(await emotes()).toBe('saved')
  })

  test('lets a write whose answer was lost be found later, though its update never came', async () => {
    transport.emitUpdate(ACCOUNT, loadout())

    write = async () => {
      return 204
    }

    expect(await emotes()).toBe('unsure')
    transport.setState(ACCOUNT, loadout({ EMOTES_WHEEL_CENTER: 50 }))
    expect(await emotes()).toBe('saved')
    expect(calls).toHaveLength(1)
  })

  test('is not forgotten for one that cannot be read', async () => {
    tell({ EMOTES_ACE: 60 })
    transport.emitUpdate(ACCOUNT, [{ id: 'account', loadout: {} }])
    transport.setState(ACCOUNT, loadout())

    expect(await emotes()).toBe('changed')
    expect(await emotes()).toBe('changed')
    expect(calls).toEqual([])
  })

  test('is not taken for the PC\'s when it is our own write, told or not', async () => {
    write = async () => {
      slots = readSlots({ EMOTES_WHEEL_CENTER: 50 })
      transport.setState(ACCOUNT, loadout())

      return 204
    }

    transport.emitUpdate(ACCOUNT, loadout())
    expect(await emotes()).toBe('saved')

    write = async () => {
      slots = readSlots({ EMOTES_ACE: 70 })
      transport.emitUpdate(ACCOUNT, loadout())

      return 204
    }

    expect(await emotes([{ from: 12, slot: 'EMOTES_ACE', to: 50 }])).toBe('unsure')
    expect(calls).toHaveLength(2)
  })

  test('stops an emote the account lost, whatever an old catalog says', async () => {
    const { path } = emoteCatalogDescriptor

    transport.emitUpdate(path, [{ itemId: 50, name: 'New' }])
    transport.setState(path, [{ itemId: 50, name: 'New', ownershipType: 'OWNED' }])

    expect(await emotes()).toBe('unavailable')
    expect(calls).toEqual([])
  })

  test('stops an emote the account loses after the catalog was read', async () => {
    onAnswer = (path) => {
      if (path === ACCOUNT) {
        transport.emitUpdate(emoteCatalogDescriptor.path, [{ itemId: 50, name: 'New' }])
      }
    }

    expect(await emotes()).toBe('unavailable')
    expect(calls).toEqual([])
  })
})

const [local] = SESSION.myTeam
const OTHER = { puuid: 'other', summonerId: 43 }

describe.each([
  ['PATCH', () => {
    return emotes()
  }, ACCOUNT],
  ['PUT', () => {
    return companion(111)
  }, companionInventoryDescriptor.path],
  ['DELETE', () => {
    return companion(0)
  }, companionInventoryDescriptor.path],
])('nothing goes out with %s', (_method, save, resource) => {
  test.each(['lost', 'refused', 'update', 'same'])('checks whose result it is after the write: %s', async (answer) => {
    const take = write

    write = async (path, body) => {
      await take(path, body)
      onRead.mockClear()

      if (answer === 'update') {
        transport.emitUpdate(LcuPaths.summoner.currentSummoner, OTHER)
        transport.setState(LcuPaths.summoner.currentSummoner, TARGET)
      } else if (answer !== 'same') {
        transport.setState(LcuPaths.summoner.currentSummoner, OTHER)
      }

      if (answer === 'refused') {
        return 500
      }

      throw new Error('timeout')
    }

    const outcome = await save()

    expect(calls).toHaveLength(1)

    if (answer === 'same') {
      expect(outcome).toBe('saved')
      expect(readShown(resource)).toBeDefined()
    } else {
      expect(outcome).not.toBe('saved')
      expect(readShown(resource)).toBeUndefined()
    }
  })

  const invalid: [string, string, unknown][] = [
    ["the account isn't the one in the player's place", LcuPaths.champSelect.session, { ...SESSION, myTeam: [{ ...local, ...OTHER }] }],
    ['only the summoner id tells them apart', LcuPaths.champSelect.session, { ...SESSION, myTeam: [{ ...local, puuid: '', summonerId: 43 }] }],
    ['nobody in the team is the player', LcuPaths.champSelect.session, { ...SESSION, myTeam: [{ ...local, cellId: 1 }] }],
    ['another account came in', LcuPaths.summoner.currentSummoner, OTHER],
    ['the account changes its summoner id', LcuPaths.summoner.currentSummoner, { puuid: 'me', summonerId: 43 }],
    ['the client is back in the lobby', LcuPaths.gameflow.phase, 'Lobby'],
    ['the game is in progress', LcuPaths.gameflow.phase, 'InProgress'],
    ['the game is of another mode', LcuPaths.gameflow.session, { gameData: { gameId: 1, queue: { gameMode: 'CHERRY', id: 450 } } }],
    ['the game is of another queue', LcuPaths.gameflow.session, { gameData: { gameId: 1, queue: { gameMode: 'CHERRY', id: 1700 } } }],
    ['the game itself is in progress', LcuPaths.gameflow.session, { ...GAME, phase: 'InProgress' }],
    ['the game itself is back in the lobby', LcuPaths.gameflow.session, { ...GAME, phase: 'Lobby' }],
    ['the game is another', LcuPaths.gameflow.session, { gameData: { gameId: 2, queue: { gameMode: 'ARAM', id: 450 } } }],
  ]

  test.each(invalid)('when %s', async (_name, path, content) => {
    transport.setState(path, content)

    expect(await save()).toBe('closed')
    expect(calls).toEqual([])
  })

  test.each(invalid)('when told while it is read that %s, even if it goes back', async (_name, path, content) => {
    onAnswer = (read, count) => {
      if (read === resource && count === 1) {
        const before = { [LcuPaths.gameflow.phase]: 'ChampSelect', [LcuPaths.gameflow.session]: GAME, [LcuPaths.champSelect.session]: SESSION }[path] ?? { puuid: 'me', summonerId: 42 }

        transport.emitUpdate(path, content)
        transport.emitUpdate(path, before)
      }
    }

    expect(await save()).toBe('closed')
    expect(calls).toEqual([])
  })

  test('when the player left the screen while it was read', async () => {
    onAnswer = (read) => {
      if (read === resource) {
        screen.abort()
      }
    }

    expect(await save()).toBe('closed')
    expect(calls).toEqual([])
  })

  test.each([LcuPaths.gameflow.phase, LcuPaths.gameflow.session, LcuPaths.summoner.currentSummoner, LcuPaths.champSelect.session])(
    'when %s fails, even with a body that looks right',
    async (path) => {
      transport.setState(path, (await transport.request(path)).content, 500)

      expect(await save()).toBe('failed')
      expect(calls).toEqual([])
    },
  )

  test('but it does where privacy leaves out who the player is', async () => {
    transport.setState(LcuPaths.champSelect.session, { ...SESSION, myTeam: [{ ...local, puuid: '', summonerId: 0 }] })
    transport.setState(LcuPaths.summoner.currentSummoner, { puuid: 'me' })

    expect(await save()).toBe('saved')
    expect(calls).toHaveLength(1)
  })

  test.each([
    ['says the same', 'ChampSelect'],
    ['does not say', undefined],
    ['says nothing', ''],
  ])('but it does when the game %s of its phase', async (_name, phase) => {
    transport.emitUpdate(LcuPaths.gameflow.session, { ...GAME, phase })

    expect(await save()).toBe('saved')
    expect(calls).toHaveLength(1)
  })

  test.each([
    ['is in progress', { ...GAME, phase: 'InProgress' }],
    ['is of another mode', { gameData: { gameId: 1, queue: { gameMode: 'CHERRY', id: 450 } }, phase: 'ChampSelect' }],
  ])('when told before SAVE that the game %s, whatever an old answer says, until told otherwise', async (_name, content) => {
    const now = { ...GAME, phase: 'ChampSelect' }

    transport.emitUpdate(LcuPaths.gameflow.session, content)
    transport.setState(LcuPaths.gameflow.session, now)

    expect(await save()).toBe('closed')
    expect(await save()).toBe('closed')
    expect(calls).toEqual([])

    transport.emitUpdate(LcuPaths.gameflow.session, now)

    expect(await save()).toBe('saved')
    expect(calls).toHaveLength(1)
  })

  test('when told before reconnecting that the game is in progress, though it answers that it is not', async () => {
    transport.emitUpdate(LcuPaths.gameflow.session, { ...GAME, phase: 'InProgress' })
    transport.setState(LcuPaths.gameflow.session, { ...GAME, phase: 'ChampSelect' })
    reconnect()

    expect(await save()).toBe('closed')
    expect(await save()).toBe('closed')
    expect(calls).toEqual([])
  })

  test('but it does after reconnecting to the same game, whatever turn it was in', async () => {
    transport.emitUpdate(LcuPaths.gameflow.session, { ...GAME, phase: 'ChampSelect' })
    transport.emitUpdate(LcuPaths.champSelect.session, {
      ...SESSION,
      actions: [[{ actorCellId: 0, championId: 0, completed: false, id: 1, type: 'pick' }]],
      timer: { phase: 'BAN_PICK' },
    })
    transport.setState(LcuPaths.champSelect.session, SESSION)
    reconnect()

    expect(await save()).toBe('saved')
    expect(calls).toHaveLength(1)
  })

  test('when the last update says the same cell spectates, though an old read allows it', async () => {
    transport.emitUpdate(LcuPaths.champSelect.session, { ...SESSION, isSpectating: true })
    transport.setState(LcuPaths.champSelect.session, SESSION)

    expect(await save()).toBe('closed')
    expect(calls).toEqual([])
  })

  test.each([
    [2, 1, 'closed'],
    [1, 1, 'saved'],
    [0, 1, 'saved'],
    [undefined, undefined, 'saved'],
  ])('with no game id in champ select and gameflow saying %s then %s', async (update, read, expected) => {
    target = { ...TARGET, gameId: 0 }
    transport.setState(LcuPaths.champSelect.session, { ...SESSION, gameId: 0 })
    transport.emitUpdate(LcuPaths.gameflow.session, { gameData: { ...GAME.gameData, gameId: update } })
    transport.setState(LcuPaths.gameflow.session, { gameData: { ...GAME.gameData, gameId: read } })

    expect(await save()).toBe(expected)
    expect(calls).toHaveLength(expected === 'saved' ? 1 : 0)
  })

  // The target doesn't have the summoner id, nor the cell the puuid
  test.each([
    ['', 1002, 1001, 'closed'],
    ['', 1001, 1001, 'saved'],
    ['', 0, 1001, 'saved'],
    ['', 1002, 0, 'saved'],
    ['me', 0, 1001, 'saved'],
  ])('unless who the player is agrees all together: cell %j/%i, account me/%i', async (puuid, cellId, summonerId, expected) => {
    target = { ...TARGET, summonerId: undefined }
    transport.setState(LcuPaths.champSelect.session, { ...SESSION, myTeam: [{ ...local, puuid, summonerId: cellId }] })
    transport.setState(LcuPaths.summoner.currentSummoner, { puuid: 'me', summonerId })

    expect(await save()).toBe(expected)
    expect(calls).toHaveLength(expected === 'saved' ? 1 : 0)
  })
})

test('nothing goes out in a queue known to be of another mode than the one the game says', async () => {
  const session = { ...SESSION, queueId: 1700 }

  transport.setState(LcuPaths.champSelect.session, session)
  transport.setState(LcuPaths.gameflow.session, { gameData: { gameId: 1, queue: { gameMode: 'ARAM', id: 1700 } } })

  expect(await emotes(undefined, { ...TARGET, gameMode: undefined, queueId: 1700 })).toBe('closed')
  expect(calls).toEqual([])
})

test.each([
  [1700, 'ARAM', true],
  [1700, 'KIWI', true],
  [1700, 'CLASSIC', true],
  [450, 'CHERRY', true],
  [420, 'CHERRY', true],
  [1700, 'CHERRY', false],
  [450, 'ARAM', false],
  [450, 'KINGPORO', false],
  [2400, 'KIWI', false],
  [2400, 'KIWI_JADE', false],
  // Two names of the Rift, a mode and a queue yet to be known
  [420, 'CLASSIC', false],
  [450, 'NEW_MODE', false],
  [9999, 'CHERRY', false],
  [undefined, 'ARAM', false],
])('queue %s and mode %s: against each other, %s', (queueId, gameMode, expected) => {
  expect(contradictsQueue(queueId, gameMode)).toBe(expected)
})
