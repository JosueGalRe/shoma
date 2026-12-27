import {
  type CatalogEmote,
  type Companion,
  type CompanionGroup,
  type CompanionLevel,
  type EmoteSlot,
  isEmoteSlot,
} from '@/core/lcu/parsers/cosmetics'
import { rankedSearch, rankName } from '@/lib/fuzzy-search-utils'

export type EmoteSort = 'acquired' | 'name'
export type CompanionSort = 'acquired' | 'default'

export interface OwnedCompanion {
  companion: Companion
  // Only the player's own, from the lowest
  levels: CompanionLevel[]
}

export interface OwnedCompanionGroup {
  // The client's own word on it, 0 for none
  acquiredAt: number
  companions: OwnedCompanion[]
  id: number
  name: string
}

export const EMOTE_SLOT_LABELS = {
  EMOTES_ACE: 'champSelect.emotes.slots.ace',
  EMOTES_FIRST_BLOOD: 'champSelect.emotes.slots.firstBlood',
  EMOTES_START: 'champSelect.emotes.slots.start',
  EMOTES_VICTORY: 'champSelect.emotes.slots.victory',
  EMOTES_WHEEL_CENTER: 'champSelect.emotes.slots.center',
  EMOTES_WHEEL_LEFT: 'champSelect.emotes.slots.left',
  EMOTES_WHEEL_LOWER: 'champSelect.emotes.slots.lower',
  EMOTES_WHEEL_LOWER_LEFT: 'champSelect.emotes.slots.lowerLeft',
  EMOTES_WHEEL_LOWER_RIGHT: 'champSelect.emotes.slots.lowerRight',
  EMOTES_WHEEL_RIGHT: 'champSelect.emotes.slots.right',
  EMOTES_WHEEL_UPPER: 'champSelect.emotes.slots.upper',
  EMOTES_WHEEL_UPPER_LEFT: 'champSelect.emotes.slots.upperLeft',
  EMOTES_WHEEL_UPPER_RIGHT: 'champSelect.emotes.slots.upperRight',
} as const satisfies Record<EmoteSlot, string>

// A draft's own changes: what it picks that isn't there already
export function readEmoteChanges(draft: Partial<Record<EmoteSlot, number>>, saved: Record<EmoteSlot, number>) {
  return Object.entries(draft).flatMap(([slot, to]) => {
    return isEmoteSlot(slot) && saved[slot] !== to ? [{ from: saved[slot], slot, to }] : []
  })
}

// The client's emote orders: the last acquired first, the last released first among them, or by name
export function sortEmotes(emotes: readonly CatalogEmote[], sort: EmoteSort): CatalogEmote[] {
  return emotes.toSorted((a, b) => {
    return sort === 'name'
      ? a.name.localeCompare(b.name)
      : b.purchaseDate - a.purchaseDate || b.releaseDate - a.releaseDate || a.name.localeCompare(b.name)
  })
}

// By an emote's name, or by a champion it's tagged with, as the client's search does
export function searchEmotes(
  emotes: readonly CatalogEmote[],
  search: string,
  championNames: ReadonlyMap<number, string>,
): readonly CatalogEmote[] {
  if (!search.trim()) {
    return emotes
  }

  return rankedSearch({
    items: emotes,
    limit: emotes.length,
    query: search,
    rankItem: (query, emote) => {
      const isTagged = emote.taggedChampionsIds.some((id) => {
        return championNames.get(id)?.toLowerCase().includes(query)
      })

      return rankName(query, emote.name) ?? (isTagged ? 3 : undefined)
    },
  })
}

// The client writes its dates as YYYYMMDDTHHmmss.SSSZ too, which Date doesn't read. 0 for none
export function readAcquiredAt(date: string): number {
  const iso = date.replace(
    /^(?<year>\d{4})(?<month>\d\d)(?<day>\d\d)T(?<hour>\d\d)(?<minute>\d\d)(?<second>\d\d)/,
    '$<year>-$<month>-$<day>T$<hour>:$<minute>:$<second>',
  )

  return Date.parse(iso) || 0
}

// The player's own companions, by family. Without the default one nor the one for none, which are
// What taking none goes back to
export function readOwnedCompanions(groups: readonly CompanionGroup[], defaultItemId: number): OwnedCompanionGroup[] {
  return groups.flatMap(({ groupId, groupName, items, purchaseDate }) => {
    const companions = items.flatMap((companion) => {
      const levels = [companion, ...companion.upgrades].filter(({ itemId, owned }) => {
        return owned && itemId !== 0 && itemId !== defaultItemId
      })

      return levels.length > 0 ? [{ companion, levels }] : []
    })

    return companions.length > 0 ? [{ acquiredAt: purchaseDate, companions, id: groupId, name: groupName }] : []
  })
}

// The client's new rarities, from the lowest
const RARITY_TAGS = ['kStandard', 'kLegendary', 'kMythic', 'kPrestige']

function compareRarity(a: Companion, b: Companion, hasRarityTags: boolean): number {
  const tagA = RARITY_TAGS.indexOf(a.TFTRarity)
  const tagB = RARITY_TAGS.indexOf(b.TFTRarity)
  const isTagged = tagA !== -1 && tagB !== -1

  if (hasRarityTags) {
    return (isTagged ? tagA - tagB : 0) || a.itemId - b.itemId
  }

  return a.rarityValue - b.rarityValue || a.itemId - b.itemId
}

// By the companion's own date, as the client, whatever its upgrades say. Those the player has only for as long as a loyalty
// Program lasts come last
function compareAcquired(a: Companion, b: Companion): number {
  return (
    Number(a.loyalty) - Number(b.loyalty) ||
    readAcquiredAt(b.purchaseDate) - readAcquiredAt(a.purchaseDate) ||
    a.name.localeCompare(b.name)
  )
}

// Without a date to go by there's no such order
export function hasAcquiredDates(groups: readonly OwnedCompanionGroup[]): boolean {
  return groups.some(({ acquiredAt, companions }) => {
    return (
      acquiredAt > 0 ||
      companions.some(({ companion }) => {
        return readAcquiredAt(companion.purchaseDate) > 0
      })
    )
  })
}

// The client's orders: its own family first, then the rest by name and each by rarity; or the last acquired first
export function sortCompanions(
  groups: readonly OwnedCompanionGroup[],
  sort: CompanionSort,
  hasRarityTags = false,
): OwnedCompanionGroup[] {
  const isByDate = sort === 'acquired'

  return groups
    .map((group) => {
      return {
        ...group,
        companions: group.companions.toSorted((a, b) => {
          return isByDate ? compareAcquired(a.companion, b.companion) : compareRarity(a.companion, b.companion, hasRarityTags)
        }),
      }
    })
    .toSorted((a, b) => {
      return (
        (isByDate ? b.acquiredAt - a.acquiredAt : 0) || Number(b.id === 0) - Number(a.id === 0) || a.name.localeCompare(b.name)
      )
    })
}

export function searchCompanions(groups: readonly OwnedCompanionGroup[], search: string): readonly OwnedCompanionGroup[] {
  const query = search.trim().toLowerCase()

  if (!query) {
    return groups
  }

  return groups.flatMap((group) => {
    const companions = group.companions.filter(({ companion, levels }) => {
      return [companion, ...levels].some(({ name }) => {
        return name.toLowerCase().includes(query)
      })
    })

    return companions.length > 0 ? [{ ...group, companions }] : []
  })
}
