import type {
  LocalizedMapCopy,
  LocalizedPerkCopy,
  LocalizedPerkStyleCopy,
  LocalizedQueueCopy,
  LocalizedSpellCopy,
} from './cdragon-types'
import type { GameQueue } from '@/core/lcu/parsers/game-queues'
import type { GameMap } from '@/core/lcu/parsers/maps'
import type { Perk, PerkStyle, RecommendedPage } from '@/core/lcu/parsers/perks'
import type { SummonerSpell } from '@/core/lcu/queries/summoner'

function nonEmptyOr<T extends string | undefined>(preferred: string | undefined, fallback: T): T | string {
  return preferred && preferred.trim().length > 0 ? preferred : fallback
}

export function localizeQueue(queue: GameQueue, localized: ReadonlyMap<number, LocalizedQueueCopy> | undefined): GameQueue {
  const copy = localized?.get(queue.id)

  if (!copy) {
    return queue
  }

  const description = copy.description.trim() || copy.shortName.trim() || copy.name.trim() || queue.description
  const name = copy.name.trim() || queue.name

  if (description === queue.description && name === queue.name) {
    return queue
  }

  return {
    ...queue,
    description,
    name,
  }
}

export function localizeQueues(
  queues: readonly GameQueue[],
  localized: ReadonlyMap<number, LocalizedQueueCopy> | undefined,
): GameQueue[] {
  if (!localized || localized.size === 0) {
    return [...queues]
  }

  return queues.map((queue) => {
    return localizeQueue(queue, localized)
  })
}

export function localizeMap(map: GameMap, localized: ReadonlyMap<number, LocalizedMapCopy> | undefined): GameMap {
  const copy = localized?.get(map.id)

  if (!copy) {
    return map
  }

  const name = nonEmptyOr(copy.name, map.name)

  if (name === map.name) {
    return map
  }

  return {
    ...map,
    name,
  }
}

export function localizeMaps(
  maps: readonly GameMap[],
  localized: ReadonlyMap<number, LocalizedMapCopy> | undefined,
): GameMap[] {
  if (!localized || localized.size === 0) {
    return [...maps]
  }

  return maps.map((map) => {
    return localizeMap(map, localized)
  })
}

export function localizeSummonerSpells(
  spells: readonly SummonerSpell[],
  localized: ReadonlyMap<number, LocalizedSpellCopy> | undefined,
): SummonerSpell[] {
  if (!localized || localized.size === 0) {
    return [...spells]
  }

  return spells.map((spell) => {
    const copy = localized.get(spell.id)

    if (!copy) {
      return spell
    }

    const name = copy.name.trim() || spell.name
    const description = nonEmptyOr(copy.description, spell.description)

    if (name === spell.name && description === spell.description) {
      return spell
    }

    return {
      ...spell,
      description,
      name,
    }
  })
}

export function localizePerks(
  perks: ReadonlyMap<number, Perk>,
  localized: ReadonlyMap<number, LocalizedPerkCopy> | undefined,
): Map<number, Perk> {
  if (!localized || localized.size === 0 || perks.size === 0) {
    return new Map(perks)
  }

  const merged = new Map<number, Perk>()

  for (const [id, perk] of perks) {
    const copy = localized.get(id)

    if (!copy) {
      merged.set(id, perk)
    } else {
      merged.set(id, {
        ...perk,
        longDesc: copy.longDesc.trim() || copy.shortDesc.trim() || perk.longDesc,
        name: copy.name.trim() || perk.name,
      })
    }
  }

  return merged
}

export function localizePerkStyles(
  styles: readonly PerkStyle[],
  localized: ReadonlyMap<number, LocalizedPerkStyleCopy> | undefined,
): PerkStyle[] {
  if (!localized || localized.size === 0) {
    return [...styles]
  }

  return styles.map((style) => {
    const copy = localized.get(style.id)

    if (!copy) {
      return style
    }

    const name = copy.name.trim() || style.name

    if (name === style.name) {
      return style
    }

    return {
      ...style,
      name,
    }
  })
}

export function localizeRecommendedPages(
  pages: readonly RecommendedPage[],
  localizedPerks: ReadonlyMap<number, LocalizedPerkCopy> | undefined,
): RecommendedPage[] {
  if (!localizedPerks || localizedPerks.size === 0) {
    return [...pages]
  }

  return pages.map((page) => {
    const [keystoneId] = page.perkIds
    const copy = keystoneId === undefined ? undefined : localizedPerks.get(keystoneId)
    const descriptor = copy?.recommendationDescriptor.trim() || page.descriptor

    if (descriptor === page.descriptor) {
      return page
    }

    return {
      ...page,
      descriptor,
    }
  })
}
