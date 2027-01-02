import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test, vi } from 'vitest'

import { QuickPlayScreen } from '@/screens/quick-play/quick-play-screen'

import {
  CATALOG,
  changeFromPc,
  click,
  clickInSheet,
  createLobby,
  createPerkPage,
  createSwiftLobby,
  emit,
  findButton,
  findSheetButton,
  getActiveTransport,
  hold,
  HOW,
  lobbyHarness,
  openPageRecommender,
  openQuickPlayPart,
  openQuickPlayPicker,
  openScreen,
  pressOption,
  QUEUES_WITHOUT_SLOTS,
  readAlerts,
  readCalls,
  readFirstSlot,
  readLastSentSlot,
  readScreen,
  settle,
  setupLobbyHarness,
} from '../helpers/lobby-harness'
import { testPicker } from '../helpers/lobby-picker-suite'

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

describe("Swift Play's options", () => {
  const RIFT_RUNES = '/lol-perks/v1/recommended-pages/champion/103/position/MIDDLE/map/11'
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`

  const LOBBY = { ...createSwiftLobby({}), partyId: 'A' }

  async function openRecommender(): Promise<void> {
    lobbyHarness.transport.setState(RIFT_RUNES, [
      {
        keystone: { id: 8010, recommendationDescriptor: 'Conqueror' },
        perks: [{ id: 8010 }],
        primaryPerkStyleId: 8000,
        secondaryPerkStyleId: 8400,
        summonerSpellIds: [4, 14],
      },
    ])

    lobbyHarness.transport.setState(LcuPaths.perks.pages, [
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

    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, LOBBY)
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
    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, lobby)
    await clickInSheet('Confirm')
    await settle(300)

    expect(lobbyHarness.calls).toEqual([])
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
    lobbyHarness.transport.setState(LcuPaths.assetServing.summonerSpells, [
      { gameModes: ['SWIFTPLAY'], iconPath: '', id: 4, name: 'Flash', summonerLevel: 1 },
      { gameModes: ['SWIFTPLAY'], iconPath: '', id: 14, name: 'Ignite', summonerLevel: 1 },
      { gameModes: ['SWIFTPLAY'], iconPath: '', id: 3, name: 'Exhaust', summonerLevel: 1 },
    ])

    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, LOBBY)
    await openQuickPlayPicker('spells')

    const exhaust = [...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed="false"]')].find((button) => {
      return button.textContent?.startsWith('Exhaust')
    })

    expect(exhaust).toBeDefined()
    exhaust?.click()
    flush()
    await settle()
    expect(exhaust?.getAttribute('aria-pressed')).toBe('true')
    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, lobby)
    await click('Confirm')
    await settle(100)
    expect(readCalls()).toEqual(sent)

    if (sent.length === 0) {
      await click('Confirm')
      expect(lobbyHarness.calls).toEqual([])
    }
  })

  test('say in the sheet that the client did not take them, and can try again', async () => {
    await openRecommender()
    lobbyHarness.replies.set(SLOTS, 500)
    await clickInSheet('Confirm')
    expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe("Couldn't save your pick.")

    lobbyHarness.replies.clear()
    await clickInSheet('Confirm')
    expect(readCalls()).toEqual([SLOTS, SLOTS])
  })
})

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
    lobbyHarness.transport.setState(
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

    lobbyHarness.transport.setState(LcuPaths.perks.pages, [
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
      lobbyHarness.transport.setState(LcuPaths.champions.queueChampionsMinimal(9, queueId), [
        { id: 1, name: 'Annie', ownership: { owned: true } },
        { id: 99, name: 'Lux', ownership: { owned: true } },
      ])
    })

    lobbyHarness.transport.setState(LcuPaths.gameQueues.queues, CATALOG)
    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, lobby)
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

    expect(lobbyHarness.calls).toHaveLength(isAfter ? 0 : 1)
    expect(readScreen()).toBe('/connected/lobby')
  })

  test.each(HOW)("doesn't write what was picked over a change from the PC, heard of %s, and starts from it", async (how) => {
    await open()
    await pressOption(pick)
    await changeFromPc(createOptions(change), how)

    if (how === 'when asked again') {
      await click('Confirm')
      await settle(100)
      expect(lobbyHarness.calls).toEqual([])
      expect(readAlerts()).toEqual(["Couldn't save your pick."])
    }

    await pressOption(pick)
    await click('Confirm')

    expect(lobbyHarness.calls).toEqual([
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

    expect(lobbyHarness.calls).toEqual([])
    // Nothing of the player's is left to save
    expect(readScreen()).toBe('/connected/lobby')
  })

  test('takes nothing back when nothing was picked', async () => {
    await open()
    await emit(LcuPaths.lobby.lobby, createOptions(change))
    await click('Confirm')
    expect(lobbyHarness.calls).toEqual([])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test('goes to the lobby after its own change, even if its event comes first', async () => {
    await open()
    await pressOption(pick)

    const release = hold(SLOTS)

    await click('Confirm')
    expect(lobbyHarness.calls).toHaveLength(1)

    const [{ body } = { body: null }] = lobbyHarness.calls

    await emit(LcuPaths.lobby.lobby, createSwiftLobby({ playerSlots: body }))
    expect(findButton('Confirm')?.disabled).toBe(true)
    await release()
    expect(readScreen()).toBe('/connected/lobby')
    expect(lobbyHarness.calls).toHaveLength(1)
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
    expect(lobbyHarness.calls).toHaveLength(sent)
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

      expect(lobbyHarness.calls).toEqual([])
      expect(readScreen()).toBe('/connected/lobby')
    })

    test('to one with slots that only its catalog tells of, it stays, and saves what is picked there', async () => {
      await open()
      await changeFromPc({ ...createOptions(), gameConfig: createLobby({ gameMode: 'BRAWL', queueId: 901 }).gameConfig }, how)
      await pressOption(pick)
      await click('Confirm')

      if (how === 'when asked again') {
        await settle(100)
        expect(lobbyHarness.calls).toEqual([])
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
    lobbyHarness.transport.setState(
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

    lobbyHarness.transport.setState(LcuPaths.perks.pages, [PAGE_7, PAGE_8])

    lobbyHarness.transport.setState(LcuPaths.champions.queueChampionsMinimal(9, 480), [
      { id: 1, name: 'Annie', ownership: { owned: true } },
      { id: 99, name: 'Lux', ownership: { owned: true } },
      { id: 103, name: 'Ahri', ownership: { owned: true } },
    ])

    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, createOptions())
    await openScreen(QuickPlayScreen, `/connected/quick-play?option=0&part=${part}&slot=first`)
  }

  // Confirms a pick, and leaves for the lobby before it's answered
  async function saveAndLeave(part: string, pick: string): Promise<() => Promise<void>> {
    await open(part)
    await pressOption(pick)

    const release = hold(SLOTS)

    await click('Confirm')
    expect(readCalls()).toEqual([SLOTS])
    await lobbyHarness.goTo('/connected/lobby')

    return release
  }

  // The options the client was sent last, as it keeps them
  function createSent(lobby: object = {}) {
    return createOptions(readFirstSlot(lobbyHarness.calls.at(-1)?.body), lobby)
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
      lobbyHarness.transport.setState(LcuPaths.lobby.lobby, lobby)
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

    lobbyHarness.replies.set(SLOTS, 500)
    await openQuickPlayPart('spells', 'second')
    await pressOption('Exhaust')
    await release()
    await settle(100)
    expect(readAlerts()).toEqual([])
    lobbyHarness.replies.clear()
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
