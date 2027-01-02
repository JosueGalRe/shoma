import { LcuPaths } from '@shoma/protocol-contract'
import { boolean, integer, maxValue, minValue, object, pipe, string } from 'valibot'

import { finiteNumber, parseOrNull } from '../parsers/base'
import {
  parseAccountLoadout,
  parseChampionIdArray,
  parseChampSelectSession,
  parsePickableSkinIds,
  parseWardSkins,
} from '../parsers/champ-select'
import { parseChampionMastery, parseQueueChampions, type QueueChampion } from '../parsers/champions'
import { parseClashChatRosters, parseClashTournaments } from '../parsers/clash'
import { parseGameQueues } from '../parsers/game-queues'
import { parseGameMaps } from '../parsers/maps'
import {
  parsePerkPages,
  parsePerks,
  parsePerkStyles,
  parseRecommendedPages,
  type Perk,
  type PerkStyle,
  type RecommendedPage,
} from '../parsers/perks'
import {
  parseBannerSkins,
  parsePlayerRegalia,
  parseSummonerRegalia,
  type PlayerRegalia,
  type SummonerRegalia,
} from '../parsers/regalia'
import { type ChampSelectSettings, parseChampSelectSettings, parseFavoriteChampionIds } from '../parsers/settings'
import { type ChampionSkin, parseChampionSkins } from '../parsers/skins'

import { lcuQueryKey } from './descriptor-utils'

import type { ChampSelectSession } from '../../../features/champ-select/champ-select-actions'
import type { LcuQueryDescriptor } from './descriptor-types'

export const champSelectSessionDescriptor = {
  parse: parseChampSelectSession,
  path: LcuPaths.champSelect.session,
  queryKey: lcuQueryKey(LcuPaths.champSelect.session),
} satisfies LcuQueryDescriptor<ChampSelectSession>

export const subsetChampionListDescriptor = {
  notFoundValue: [],
  parse: parseChampionIdArray,
  path: LcuPaths.champSelect.subsetChampionList,
  queryKey: lcuQueryKey(LcuPaths.champSelect.subsetChampionList),
} satisfies LcuQueryDescriptor<ReturnType<typeof parseChampionIdArray>>

export const pickableChampionIdsDescriptor = {
  notFoundValue: [],
  parse: parseChampionIdArray,
  path: LcuPaths.champSelect.pickableChampionIds,
  queryKey: lcuQueryKey(LcuPaths.champSelect.pickableChampionIds),
} satisfies LcuQueryDescriptor<ReturnType<typeof parseChampionIdArray>>

export const bannableChampionIdsDescriptor = {
  notFoundValue: [],
  parse: parseChampionIdArray,
  path: LcuPaths.champSelect.bannableChampionIds,
  queryKey: lcuQueryKey(LcuPaths.champSelect.bannableChampionIds),
} satisfies LcuQueryDescriptor<ReturnType<typeof parseChampionIdArray>>

export const pickableSkinIdsDescriptor = {
  notFoundValue: [],
  parse: parsePickableSkinIds,
  path: LcuPaths.champSelect.pickableSkinIds,
  queryKey: lcuQueryKey(LcuPaths.champSelect.pickableSkinIds),
} satisfies LcuQueryDescriptor<ReturnType<typeof parsePickableSkinIds>>

export function wardSkinsDescriptor(summonerId: number) {
  const path = LcuPaths.collections.wardSkins(summonerId)

  return {
    notFoundValue: [],
    parse: parseWardSkins,
    path,
    queryKey: lcuQueryKey(path),
    staleTime: Infinity,
  } satisfies LcuQueryDescriptor<ReturnType<typeof parseWardSkins>>
}

export const accountLoadoutDescriptor = {
  parse: parseAccountLoadout,
  path: LcuPaths.loadouts.account,
  queryKey: lcuQueryKey(LcuPaths.loadouts.account),
} satisfies LcuQueryDescriptor<ReturnType<typeof parseAccountLoadout>>

export const bannerSkinsDescriptor = {
  parse: parseBannerSkins,
  path: LcuPaths.assetServing.regalia,
  queryKey: lcuQueryKey(LcuPaths.assetServing.regalia),
  staleTime: Infinity,
} satisfies LcuQueryDescriptor<Record<string, string>>

export function playerRegaliaDescriptor(puuid: string) {
  const path = LcuPaths.challenges.playerSummary(puuid)

  return {
    parse: parsePlayerRegalia,
    path,
    queryKey: lcuQueryKey(path),
    // Players change them between games, not while in a lobby
    staleTime: 5 * 60_000,
  } satisfies LcuQueryDescriptor<PlayerRegalia>
}

export function summonerRegaliaDescriptor(summonerId: number) {
  const path = LcuPaths.regalia.summoner(summonerId)

  return {
    parse: parseSummonerRegalia,
    path,
    queryKey: lcuQueryKey(path),
    staleTime: 5 * 60_000,
  } satisfies LcuQueryDescriptor<SummonerRegalia>
}

// Swift Play's champion picker: what the player can take into the lobby's queue
export function queueChampionsDescriptor(summonerId: number, queueId: number) {
  const path = LcuPaths.champions.queueChampionsMinimal(summonerId, queueId)

  return {
    notFoundValue: [],
    parse: parseQueueChampions,
    path,
    queryKey: lcuQueryKey(path),
    staleTime: 5 * 60_000,
  } satisfies LcuQueryDescriptor<QueueChampion[]>
}

export function championSkinsDescriptor(summonerId: number, championId: number) {
  const path = LcuPaths.champions.championSkins(summonerId, championId)

  return {
    notFoundValue: [],
    parse: parseChampionSkins,
    path,
    queryKey: lcuQueryKey(path),
    staleTime: 5 * 60_000,
  } satisfies LcuQueryDescriptor<ChampionSkin[]>
}

export const championMasteryDescriptor = {
  parse: parseChampionMastery,
  path: LcuPaths.championMastery.localPlayer,
  queryKey: lcuQueryKey(LcuPaths.championMastery.localPlayer),
  staleTime: 5 * 60_000,
} satisfies LcuQueryDescriptor<Map<number, number>>

export const favoriteChampionsDescriptor = {
  parse: parseFavoriteChampionIds,
  path: LcuPaths.settings.champSelectPreferences,
  queryKey: lcuQueryKey(LcuPaths.settings.champSelectPreferences),
} satisfies LcuQueryDescriptor<Set<number>>

export const champSelectSettingsDescriptor = {
  parse: parseChampSelectSettings,
  path: LcuPaths.settings.champSelect,
  queryKey: lcuQueryKey(LcuPaths.settings.champSelect),
} satisfies LcuQueryDescriptor<ChampSelectSettings>

// The client's rune recommender for a champion in a position on a map
export function recommendedPagesDescriptor(championId: number, position: string, mapId: number) {
  const path = LcuPaths.perks.recommendedPages(championId, position, mapId)

  return {
    parse: (content: unknown) => {
      const pages = parseRecommendedPages(content)

      // Only an empty list says there are none
      if (!Array.isArray(content) || (content.length > 0 && pages.length === 0)) {
        throw new TypeError('The client has no answer for the recommended pages')
      }

      return pages
    },
    path,
    queryKey: lcuQueryKey(path),
    staleTime: 5 * 60_000,
    strict: true,
  } satisfies LcuQueryDescriptor<RecommendedPage[]>
}

export const gameQueuesDescriptor = {
  parse: parseGameQueues,
  path: LcuPaths.gameQueues.queues,
  queryKey: lcuQueryKey(LcuPaths.gameQueues.queues),
  staleTime: Infinity,
} satisfies LcuQueryDescriptor<ReturnType<typeof parseGameQueues>>

export const gameMapsDescriptor = {
  parse: parseGameMaps,
  path: LcuPaths.maps.maps,
  queryKey: lcuQueryKey(LcuPaths.maps.maps),
  staleTime: Infinity,
} satisfies LcuQueryDescriptor<ReturnType<typeof parseGameMaps>>

export const clashTournamentsDescriptor = {
  parse: parseClashTournaments,
  path: LcuPaths.clash.tournaments,
  queryKey: lcuQueryKey(LcuPaths.clash.tournaments),
  staleTime: 60_000,
} satisfies LcuQueryDescriptor<ReturnType<typeof parseClashTournaments>>

export const clashChatRostersDescriptor = {
  parse: parseClashChatRosters,
  path: LcuPaths.clash.chatRosters,
  queryKey: lcuQueryKey(LcuPaths.clash.chatRosters),
} satisfies LcuQueryDescriptor<ReturnType<typeof parseClashChatRosters>>

export const clashVisibleDescriptor = {
  parse: (content: unknown): boolean => {
    const parsed = parseOrNull(boolean(), content)

    return parsed ?? false
  },
  path: LcuPaths.clash.visible,
  queryKey: lcuQueryKey(LcuPaths.clash.visible),
  staleTime: 30_000,
} satisfies LcuQueryDescriptor<boolean>

export const perksPagesDescriptor = {
  // Only a list says which pages there are, even none
  parse: (content: unknown) => {
    return Array.isArray(content) ? parsePerkPages(content) : null
  },
  path: LcuPaths.perks.pages,
  queryKey: lcuQueryKey(LcuPaths.perks.pages),
  strict: true,
} satisfies LcuQueryDescriptor<ReturnType<typeof parsePerkPages>>

export const perkStylesDescriptor = {
  parse: parsePerkStyles,
  path: LcuPaths.perks.styles,
  queryKey: lcuQueryKey(LcuPaths.perks.styles),
  staleTime: Infinity,
} satisfies LcuQueryDescriptor<PerkStyle[]>

export const perksDescriptor = {
  parse: parsePerks,
  path: LcuPaths.perks.perks,
  queryKey: lcuQueryKey(LcuPaths.perks.perks),
  staleTime: Infinity,
} satisfies LcuQueryDescriptor<Map<number, Perk>>

// The same pages where they're written straight from the list, and so have to be the last ones told
export const writablePerksPagesDescriptor = { ...perksPagesDescriptor, dropsUnused: true }

// The client's own type for it, an int32
const CurrentPageSchema = object({ id: pipe(finiteNumber, integer(), minValue(-2_147_483_648), maxValue(2_147_483_647)) })

// Which page is in use. Nothing says how the client tells that none is: a missing or an empty one is an error too
export const perksCurrentPageDescriptor = {
  dropsUnused: true,
  parse: (content: unknown) => {
    return parseOrNull(CurrentPageSchema, content)
  },
  path: LcuPaths.perks.currentPage,
  queryKey: lcuQueryKey(LcuPaths.perks.currentPage),
  strict: true,
} satisfies LcuQueryDescriptor<{ id: number }>

export function platformConfigDescriptor(namespace: string, key: string) {
  const path = LcuPaths.platformConfig.namespaceKey(namespace, key)

  return {
    parse: (content: unknown) => {
      return parseOrNull(string(), content)
    },
    path,
    queryKey: lcuQueryKey(path),
    staleTime: Infinity,
  } satisfies LcuQueryDescriptor<string>
}
