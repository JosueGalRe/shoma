import { describe, expect, test } from 'vitest'

import { parseAccountLoadout } from '../../../src/core/lcu/parsers/champ-select'
import { parseChampionAbilities } from '../../../src/core/lcu/parsers/champion-abilities'
import {
  EMOTE_SLOTS,
  EMPTY_EMOTE_ID,
  parseCompanionInventory,
  parseConfigSwitch,
  parseDisabledContent,
  parseEmoteCatalog,
} from '../../../src/core/lcu/parsers/cosmetics'
import { championAbilitiesDescriptor } from '../../../src/core/lcu/queries'

function createSlots(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...Object.fromEntries(
      EMOTE_SLOTS.map((slot, index) => {
        return [slot, { inventoryType: 'EMOTE', itemId: index + 1 }]
      }),
    ),
    ...changes,
  }
}

function readEmotes(loadout: Record<string, unknown>) {
  return parseAccountLoadout([{ id: 'account', loadout }])?.emotes
}

describe('the emotes of the account', () => {
  test('are the nine of the wheel and the four reactions', () => {
    const emotes = readEmotes(createSlots())

    expect(Object.keys(emotes ?? {})).toHaveLength(13)
    expect(emotes).toMatchObject({ EMOTES_VICTORY: 13, EMOTES_WHEEL_CENTER: 1 })
  })

  test.each([0, -1])('have nothing in a slot with %i', (itemId) => {
    expect(readEmotes(createSlots({ EMOTES_ACE: { itemId } }))?.EMOTES_ACE).toBe(EMPTY_EMOTE_ID)
  })

  test.each([undefined, null, {}, { itemId: null }, { itemId: '7' }, { itemId: 7.5 }])(
    'are unknown, not empty, with %j in one slot',
    (slot) => {
      const loadout = parseAccountLoadout([
        { id: 'account', loadout: createSlots({ EMOTES_ACE: slot, WARD_SKIN_SLOT: { itemId: 3 } }) },
      ])

      expect(loadout).toEqual({ emotes: null, id: 'account', wardSkinId: 3 })
    },
  )
})

test('an emote only the store has comes without ownership', () => {
  expect(
    parseEmoteCatalog([{ itemId: 1, name: 'Mine', ownershipType: 'OWNED' }, { itemId: 2, name: 'Store' }, { name: 'No id' }])?.map(
      ({ itemId, ownershipType }) => {
        return [itemId, ownershipType]
      },
    ),
  ).toEqual([
    [1, 'OWNED'],
    [2, undefined],
  ])
  expect(parseEmoteCatalog({})).toBeNull()
})

test.each([
  [true, true],
  ['True', true],
  ['false', false],
  [false, false],
  ['', null],
  [1, null],
  [null, null],
])('the switch %j reads as %j', (content, expected) => {
  expect(parseConfigSwitch(content)).toBe(expected)
})

describe('what each queue leaves out', () => {
  test('is by content id, and nothing where it names none', () => {
    expect(parseDisabledContent({ 450: { contentIds: ['a'] } })).toEqual({ 450: ['a'] })
    expect(parseDisabledContent({})).toEqual({})
  })

  test.each([null, [], 'a', { 450: {} }, { 450: { contentIds: [1] } }, { 450: { contentIds: ['a'] }, 480: null }])(
    'is unknown with %j',
    (content) => {
      expect(parseDisabledContent(content)).toBeNull()
    },
  )
})

test('an inventory whose groups cannot all be read is no inventory', () => {
  const inventory = { defaultItemId: 1, groups: [], selectedLoadoutItem: { itemId: 0 } }

  expect(parseCompanionInventory(inventory)).toMatchObject({ defaultItemId: 1, groups: [] })
  expect(parseCompanionInventory({ ...inventory, groups: [{ groupId: 1 }] })).toBeNull()
  expect(parseCompanionInventory({ ...inventory, selectedLoadoutItem: null })).toBeNull()
})

describe('the abilities of a champion', () => {
  const champion = {
    id: 910,
    name: 'Hwei',
    passive: { description: 'Marks.', name: 'Signature' },
    spellbookOverride: [[{ name: 'Fire', spellKey: 'qq' }], null],
    spells: ['r', 'e', 'w', 'q'].map((spellKey) => {
      return { name: `Spell ${spellKey}`, spellKey }
    }),
  }

  test('go by key, whatever the order they come in, each with what it becomes', () => {
    const abilities = parseChampionAbilities(champion)?.abilities

    expect(
      abilities?.map(({ key, name }) => {
        return [key, name]
      }),
    ).toEqual([
      ['passive', 'Signature'],
      ['q', 'Spell q'],
      ['w', 'Spell w'],
      ['e', 'Spell e'],
      ['r', 'Spell r'],
    ])
    expect(abilities?.[1]?.variants).toEqual([{ description: '', key: 'qq', name: 'Fire' }])
  })

  test("are never another champion's", () => {
    expect(championAbilitiesDescriptor(910).parse(champion)?.name).toBe('Hwei')
    expect(championAbilitiesDescriptor(1).parse(champion)).toBeNull()
  })
})
