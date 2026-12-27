import { describe, expect, test } from 'vitest'

import { CellId, ChampionId } from '@/core/types/branded'

import {
  hasAcquiredDates,
  readAcquiredAt,
  readEmoteChanges,
  readOwnedCompanions,
  searchCompanions,
  searchEmotes,
  sortCompanions,
  sortEmotes,
} from '@/features/champ-select/cosmetic-utils'
import { canChangeEmotes, canChangeLoadout, hasLoadout, supportsCompanions } from '@/features/champ-select/loadout-access'

import type { ChampSelectSession } from '@/features/champ-select/champ-select-actions'
import type { CatalogEmote, Companion, CompanionLevel, EmoteLoadout } from '@/core/lcu/parsers/cosmetics'

function createEmote(itemId: number, name: string, changes: Partial<CatalogEmote> = {}): CatalogEmote {
  return {
    imagePath: '',
    itemId,
    name,
    ownershipType: 'OWNED',
    purchaseDate: 0,
    releaseDate: 0,
    taggedChampionsIds: [],
    ...changes,
  }
}

function createLevel(itemId: number, name: string, changes: Partial<CompanionLevel> = {}): CompanionLevel {
  return {
    TFTRarity: '',
    contentId: `c${itemId}`,
    description: '',
    itemId,
    level: 1,
    loadoutsIcon: '',
    loyalty: false,
    name,
    owned: true,
    purchaseDate: '',
    rarityValue: 1,
    ...changes,
  }
}

function createCompanion(itemId: number, name: string, changes: Partial<Companion> = {}): Companion {
  return { ...createLevel(itemId, name, changes), upgrades: changes.upgrades ?? [] }
}

describe('emotes', () => {
  const emotes = [
    createEmote(1, 'Bee', { purchaseDate: 1 }),
    createEmote(2, 'Ant', { purchaseDate: 2, taggedChampionsIds: [103] }),
    createEmote(3, 'Cat', { purchaseDate: 2, releaseDate: 5 }),
  ]

  function readIds(list: readonly CatalogEmote[]) {
    return list.map(({ itemId }) => {
      return itemId
    })
  }

  test('go by acquisition, then by release, or by name', () => {
    expect(readIds(sortEmotes(emotes, 'acquired'))).toEqual([3, 2, 1])
    expect(readIds(sortEmotes(emotes, 'name'))).toEqual([2, 1, 3])
  })

  test('are found by name or by the champion they are of', () => {
    const names = new Map([[103, 'Ahri']])

    expect(readIds(searchEmotes(emotes, ' cat ', names))).toEqual([3])
    expect(readIds(searchEmotes(emotes, 'ahri', names))).toEqual([2])
    expect(readIds(searchEmotes(emotes, 'zed', names))).toEqual([])
  })

  test('change only where the draft says something else', () => {
    const saved = { EMOTES_ACE: 1, EMOTES_START: 2 } as Partial<EmoteLoadout> as EmoteLoadout

    expect(readEmoteChanges({ EMOTES_ACE: 5, EMOTES_START: 2 }, saved)).toEqual([{ from: 1, slot: 'EMOTES_ACE', to: 5 }])
  })
})

describe('companions', () => {
  const groups = [
    {
      groupId: 2,
      groupName: 'Beasts',
      purchaseDate: 5,
      items: [
        createCompanion(20, 'Wolf', { purchaseDate: '20260301T000000.000Z' }),
        createCompanion(21, 'Store', { owned: false }),
      ],
    },
    { groupId: 3, groupName: 'Store only', purchaseDate: 0, items: [createCompanion(30, 'Whale', { owned: false })] },
    {
      groupId: 0,
      groupName: 'Sprites',
      purchaseDate: 0,
      items: [
        createCompanion(1, 'Default'),
        createCompanion(12, 'Turtle', { rarityValue: 2 }),
        createCompanion(10, 'Dragon', {
          upgrades: [createLevel(11, 'Dragon', { level: 2 }), createLevel(13, 'Dragon', { owned: false })],
        }),
      ],
    },
  ]
  const owned = readOwnedCompanions(groups, 1)

  function readTree(list: ReturnType<typeof sortCompanions>) {
    return list.map(({ companions, name }) => {
      return [
        name,
        companions.map(({ levels }) => {
          return levels.map(({ itemId }) => {
            return itemId
          })
        }),
      ]
    })
  }

  test("are the player's own levels, without the default one", () => {
    expect(readTree(owned)).toEqual([
      ['Beasts', [[20]]],
      ['Sprites', [[12], [10, 11]]],
    ])
  })

  test("go in the client's order, or the last acquired first", () => {
    expect(readTree(sortCompanions(owned, 'default'))).toEqual([
      ['Sprites', [[10, 11], [12]]],
      ['Beasts', [[20]]],
    ])

    expect(sortCompanions(owned, 'acquired')[0]?.name).toBe('Beasts')
    expect(hasAcquiredDates(owned)).toBe(true)
    expect(hasAcquiredDates(owned.slice(1))).toBe(false)
  })

  test("go by the family's own date and by the companion's, not by its upgrades'", () => {
    const [beasts, sprites] = owned
    const upgraded = createCompanion(40, 'Upgraded', { purchaseDate: '20250101T000000.000Z' })
    const recent = createCompanion(41, 'Recent', { purchaseDate: '20250601T000000.000Z' })
    const family = {
      acquiredAt: 1,
      companions: [
        { companion: upgraded, levels: [upgraded, createLevel(42, 'Upgraded', { purchaseDate: '20260601T000000.000Z' })] },
        { companion: recent, levels: [recent] },
      ],
      id: 7,
      name: 'Alpha',
    }

    expect(readTree(sortCompanions([...(sprites ? [sprites] : []), family, ...(beasts ? [beasts] : [])], 'acquired'))).toEqual([
      ['Beasts', [[20]]],
      ['Alpha', [[41], [40, 42]]],
      ['Sprites', [[10, 11], [12]]],
    ])
  })

  test("go by the client's new rarities only where it does", () => {
    const [family] = readOwnedCompanions(
      [
        {
          groupId: 0,
          groupName: 'Sprites',
          items: [
            createCompanion(50, 'Mythic', { TFTRarity: 'kMythic', rarityValue: 0 }),
            createCompanion(51, 'Standard', { TFTRarity: 'kStandard', rarityValue: 2 }),
          ],
          purchaseDate: 0,
        },
      ],
      1,
    )

    expect(readTree(sortCompanions(family ? [family] : [], 'default'))).toEqual([['Sprites', [[50], [51]]]])
    expect(readTree(sortCompanions(family ? [family] : [], 'default', true))).toEqual([['Sprites', [[51], [50]]]])
  })

  test('leave out what stands for none', () => {
    const none = createCompanion(0, 'None', { contentId: 'NONE_OPTION' })

    expect(readOwnedCompanions([{ groupId: 0, groupName: 'Sprites', items: [none], purchaseDate: 0 }], 1)).toEqual([])
  })

  test('are found by name, leaving no empty family', () => {
    expect(readTree([...searchCompanions(owned, 'drag')])).toEqual([['Sprites', [[10, 11]]]])
  })

  test('have a date in either of its forms, or none', () => {
    expect(readAcquiredAt('20260301T101500.000Z')).toBe(Date.UTC(2026, 2, 1, 10, 15))
    expect(readAcquiredAt('2026-03-01T10:15:00.000Z')).toBe(Date.UTC(2026, 2, 1, 10, 15))
    expect(readAcquiredAt('')).toBe(0)
  })
})

describe('when they can be changed', () => {
  function createSession(changes: Partial<ChampSelectSession> = {}, phase = 'FINALIZATION'): ChampSelectSession {
    return {
      actions: [],
      localPlayerCellId: CellId(0),
      myTeam: [{ cellId: CellId(0), championId: ChampionId(1) }],
      timer: { phase },
      ...changes,
    }
  }

  function pick(completed: boolean) {
    return [[{ actorCellId: CellId(0), championId: ChampionId(1), completed, id: 1, type: 'pick' as const }]]
  }

  test.each([
    ['in finalization', createSession(), true],
    ['without a session', null, false],
    ['without a phase', createSession({ timer: undefined }), false],
    ['as the game starts', createSession({}, 'GAME_STARTING'), false],
    ['while spectating', createSession({ isSpectating: true }), false],
    ['with others in the team only', createSession({ localPlayerCellId: CellId(3) }), false],
    ['with nobody in the team', createSession({ myTeam: [] }), false],
    ["while ARAM's cards are picked", createSession({ allowSubsetChampionPicks: true }, 'BAN_PICK'), false],
    ["after ARAM's cards", createSession({ allowSubsetChampionPicks: true }), true],
  ])('the loadout %s: %#', (_name, session, expected) => {
    expect(canChangeLoadout(session)).toBe(expected)
  })

  test('the emotes, only once the player has their champion', () => {
    expect(canChangeEmotes(createSession({ actions: pick(false) }, 'BAN_PICK'))).toBe(false)
    expect(canChangeEmotes(createSession({ actions: pick(true) }, 'BAN_PICK'))).toBe(true)
    expect(canChangeEmotes(createSession({ myTeam: [] }))).toBe(false)
  })

  test('the loadout stays shown as the game starts', () => {
    expect(hasLoadout(createSession({}, 'GAME_STARTING'))).toBe(true)
    expect(hasLoadout(createSession({ allowSubsetChampionPicks: true }, 'BAN_PICK'))).toBe(false)
  })

  test('companions are for ARAM and its Mayhem', () => {
    expect(['ARAM', 'KIWI', 'CHERRY', 'CLASSIC', 'TFT'].map(supportsCompanions)).toEqual([true, true, false, false, false])
  })
})
