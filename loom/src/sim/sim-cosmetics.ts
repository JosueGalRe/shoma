import { LcuPaths, type LCUTypes } from '@shoma/protocol-contract'

import {
  bannerSkinsDescriptor,
  companionInventoryDescriptor,
  companionLastAcquiredDescriptor,
  companionPickerDescriptor,
  disabledCompanionsDescriptor,
  emoteButtonDescriptor,
  emoteCatalogDescriptor,
  emotePanelDescriptor,
} from '@/core/lcu/queries'
import { isRecord } from '@/lib/type-guards'

import type { SimCaptures, SimPerson } from './sim-types'

// Keep each friend's rank stable across kicks, rejoins and changes of party owner.
export function simRegaliaDto(person: SimPerson, friendIndex: number): LCUTypes.LolRegaliaRegalia {
  const tier = ['CHALLENGER', 'IRON', 'EMERALD', 'DIAMOND'][friendIndex]
  const profile = { bannerType: 'blank', profileIconId: person.iconId, summonerLevel: person.level }

  if (!tier) {
    return { ...profile, crestType: 'prestige', selectedPrestigeCrest: 0 }
  }

  return {
    ...profile,
    crestType: 'ranked',
    highestRankedEntry: { division: 'I', queueType: 'RANKED_SOLO_5x5', splitRewardLevel: 0, tier },
    selectedPrestigeCrest: 0,
  }
}

// Made up: no capture has them, and none should. The art is the champions', which everyone has
const DEFAULT_COMPANION_ID = 1
const SELECTED_COMPANION_ID = 102
const DAY_MS = 86_400_000
const FIRST_DAY = Date.UTC(2026, 0, 1)

function championIcon(id: number): string {
  return `/lol-game-data/assets/v1/champion-icons/${id}.png`
}

const EMOTES = Array.from({ length: 24 }, (_, index) => {
  const id = index + 1

  return {
    imagePath: championIcon(id),
    inventoryType: 'EMOTE',
    itemId: 9000 + id,
    name: `Sim Emote ${String(id).padStart(2, '0')}`,
    // The last two are only in the store
    ...(id > 22 ? { owned: false } : { owned: true, ownershipType: id > 20 ? 'F2P' : 'OWNED' }),
    purchaseDate: FIRST_DAY + ((id * 7) % 22) * DAY_MS,
    releaseDate: FIRST_DAY - id * DAY_MS,
    taggedChampionsIds: [id],
  }
})

function companionLevel(id: number, name: string, { level = 1, owned = true, rarityValue = 1 } = {}) {
  return {
    TFTRarity: 'kStandard',
    contentId: `sim-companion-${id}`,
    description: `${name}, level ${level}.`,
    f2p: false,
    itemId: id,
    level,
    loadoutsIcon: championIcon((id % 100) + level),
    loyalty: false,
    name,
    owned,
    purchaseDate: `202601${String((id % 27) + 1).padStart(2, '0')}T120000.000Z`,
    rarityValue,
    selected: id === SELECTED_COMPANION_ID,
  }
}

const GROUPS = [
  {
    groupId: 0,
    groupName: 'Sim Sprites',
    items: [
      { ...companionLevel(DEFAULT_COMPANION_ID, 'Sim Sprite'), upgrades: [] },
      {
        ...companionLevel(101, 'Sim Dragon'),
        upgrades: [
          companionLevel(102, 'Sim Dragon', { level: 2 }),
          companionLevel(103, 'Sim Dragon', { level: 3, owned: false }),
        ],
      },
      { ...companionLevel(111, 'Sim Turtle', { rarityValue: 2 }), upgrades: [] },
    ],
    purchaseDate: FIRST_DAY + 3 * DAY_MS,
  },
  {
    groupId: 2,
    groupName: 'Sim Beasts',
    items: [
      { ...companionLevel(121, 'Sim Wolf'), upgrades: [] },
      // The one ARAM leaves out
      { ...companionLevel(122, 'Sim Bear'), upgrades: [] },
      { ...companionLevel(123, 'Sim Fox', { owned: false }), upgrades: [] },
    ],
    purchaseDate: FIRST_DAY + 13 * DAY_MS,
  },
  {
    groupId: 1,
    groupName: 'Sim Store',
    items: [{ ...companionLevel(131, 'Sim Whale', { owned: false }), upgrades: [] }],
    purchaseDate: 0,
  },
]

function selectedItem(itemId: number) {
  const level = GROUPS.flatMap(({ items }) => {
    return items.flatMap((item) => {
      return [item, ...item.upgrades]
    })
  }).find((each) => {
    return each.itemId === itemId
  })

  return level?.owned ? level : null
}

const NO_COMPANION = { contentId: '', itemId: 0, loadoutsIcon: '', name: '' }

function companionInventory(selectedLoadoutItem: object) {
  return {
    defaultItemId: DEFAULT_COMPANION_ID,
    didResetSelection: false,
    groups: GROUPS.map((group) => {
      const owned = group.items.filter((item) => {
        return item.owned
      })

      return { ...group, numAvailable: group.items.length, numOwned: owned.length, purchaseDate: group.purchaseDate }
    }),
    selectedLoadoutItem,
  }
}

// The inventory with another companion picked, 0 for none. Null when the account doesn't have it, which the client refuses
export function withSimCompanion(itemId: unknown): object | null {
  const selected = itemId === 0 ? NO_COMPANION : selectedItem(Number(itemId))

  return selected ? companionInventory(selected) : null
}

function emoteSlot(itemId: number) {
  return { contentId: '', data: '', inventoryType: 'EMOTE', itemId }
}

// Under the captures: a loadout captured from an account goes before this one
export const SIM_COSMETICS: SimCaptures = Object.fromEntries(
  [
    {
      content: [{ assetPath: '/lol-game-data/assets/ASSETS/Regalia/BannerSkins/default.png', id: '1', regaliaType: 'kBanner' }],
      path: bannerSkinsDescriptor.path,
    },
    { content: true, path: emoteButtonDescriptor.path },
    { content: true, path: emotePanelDescriptor.path },
    { content: true, path: companionPickerDescriptor.path },
    { content: true, path: companionLastAcquiredDescriptor.path },
    { content: { 450: { contentIds: ['sim-companion-122'] } }, path: disabledCompanionsDescriptor.path },
    { content: EMOTES, path: emoteCatalogDescriptor.path },
    { content: withSimCompanion(SELECTED_COMPANION_ID), path: companionInventoryDescriptor.path },
    {
      content: [
        {
          id: 'sim-loadout',
          loadout: {
            EMOTES_ACE: emoteSlot(-1),
            EMOTES_FIRST_BLOOD: emoteSlot(-1),
            EMOTES_START: emoteSlot(9001),
            EMOTES_VICTORY: emoteSlot(9002),
            EMOTES_WHEEL_CENTER: emoteSlot(9003),
            EMOTES_WHEEL_LEFT: emoteSlot(-1),
            EMOTES_WHEEL_LOWER: emoteSlot(9004),
            EMOTES_WHEEL_LOWER_LEFT: emoteSlot(-1),
            EMOTES_WHEEL_LOWER_RIGHT: emoteSlot(-1),
            // The same one twice, and one that's not in the catalog
            EMOTES_WHEEL_RIGHT: emoteSlot(9003),
            EMOTES_WHEEL_UPPER: emoteSlot(8999),
            EMOTES_WHEEL_UPPER_LEFT: emoteSlot(-1),
            EMOTES_WHEEL_UPPER_RIGHT: emoteSlot(-1),
          },
          name: 'Sim',
          refreshTime: '',
          scope: 'ACCOUNT',
        },
      ],
      path: LcuPaths.loadouts.account,
    },
  ].map(({ content, path }) => {
    return [path, { content, status: 200 }]
  }),
)

// A champion's abilities, made up over its own id and name
export function simAbilitiesDto(id: number, summaries: unknown) {
  const summary: unknown = Array.isArray(summaries)
    ? summaries.find((each: unknown) => {
        return isRecord(each) && each.id === id
      })
    : null
  const name = isRecord(summary) && typeof summary.name === 'string' ? summary.name : `Champion ${id}`

  function ability(key: string) {
    return {
      abilityIconPath: championIcon(id),
      description: `What <b>${name}</b> does with ${key}.<br>Its second line.`,
      name: `${name} ${key}`,
    }
  }

  return {
    id,
    name,
    passive: ability('passive'),
    spells: ['q', 'w', 'e', 'r'].map((spellKey) => {
      return { ...ability(spellKey.toUpperCase()), spellKey }
    }),
    squarePortraitPath: championIcon(id),
    title: 'the Simulated',
  }
}
