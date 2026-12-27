import { LcuPaths } from '@shoma/protocol-contract'
import { boolean, object } from 'valibot'

import { parseOrNull } from '../parsers/base'
import { type ChampionAbilities, parseChampionAbilities } from '../parsers/champion-abilities'
import {
  type CatalogEmote,
  type CompanionInventory,
  parseCompanionInventory,
  parseConfigSwitch,
  parseDisabledContent,
  parseEmoteCatalog,
} from '../parsers/cosmetics'

import { lcuQueryKey } from './descriptor-utils'

import type { LcuQueryDescriptor } from './descriptor-types'

// PUT with the companion's itemId as a bare number, DELETE without a body for the default one or none
export const COMPANION_SELECTION_PATH = '/lol-cosmetics/v1/selection/companion'

const EMOTE_CATALOG_PATH = '/lol-catalog/v1/items/EMOTE'
// The `default` set is ARAM's; Teamfight Tactics has its own
const COMPANIONS_PATH = '/lol-cosmetics/v1/inventories/default/companions'
const TFT_SETTINGS_PATH = '/lol-client-config/v3/client-config/lol.client_settings.tft'

// The abilities of a champion as the client words them. Another champion's answer is an error, not this one's
export function championAbilitiesDescriptor(championId: number) {
  const path = `/lol-game-data/assets/v1/champions/${championId}.json`

  return {
    parse: (content: unknown) => {
      const champion = parseChampionAbilities(content)

      return champion?.id === championId ? champion : null
    },
    path,
    queryKey: lcuQueryKey(path),
    staleTime: Infinity,
    strict: true,
  } satisfies LcuQueryDescriptor<ChampionAbilities>
}

// A few MB with everything in the store: only asked for by what needs it
export const emoteCatalogDescriptor = {
  parse: parseEmoteCatalog,
  path: EMOTE_CATALOG_PATH,
  queryKey: lcuQueryKey(EMOTE_CATALOG_PATH),
  staleTime: 5 * 60_000,
  strict: true,
} satisfies LcuQueryDescriptor<CatalogEmote[]>

export const companionInventoryDescriptor = {
  parse: parseCompanionInventory,
  path: COMPANIONS_PATH,
  queryKey: lcuQueryKey(COMPANIONS_PATH),
  staleTime: 5 * 60_000,
  strict: true,
} satisfies LcuQueryDescriptor<CompanionInventory>

function configSwitchDescriptor(namespace: string, key: string) {
  const path = LcuPaths.platformConfig.namespaceKey(namespace, key)

  return {
    // One that isn't there is off, as the client takes it
    notFoundValue: false,
    parse: parseConfigSwitch,
    path,
    queryKey: lcuQueryKey(path),
    staleTime: Infinity,
    strict: true,
  } satisfies LcuQueryDescriptor<boolean>
}

// The client shows its emote button in champ select with both on, and its companion picker with its own
export const emoteButtonDescriptor = configSwitchDescriptor('LcuChampionSelect', 'ShowEmoteButton')
export const emotePanelDescriptor = configSwitchDescriptor('Emotes', 'IsEmotePanelEnabled')
export const companionPickerDescriptor = configSwitchDescriptor('Companions', 'SelectorInChampSelectEnabled')

const DISABLED_COMPANIONS_PATH = `${TFT_SETTINGS_PATH}.tft_loadouts_disabled_content_by_queue`

export const disabledCompanionsDescriptor = {
  parse: parseDisabledContent,
  path: DISABLED_COMPANIONS_PATH,
  queryKey: lcuQueryKey(DISABLED_COMPANIONS_PATH),
  staleTime: 5 * 60_000,
  strict: true,
} satisfies LcuQueryDescriptor<Record<string, string[]>>

const RARITY_TAGS_PATH = `${TFT_SETTINGS_PATH}.tft_content_retiering`
const RarityTagsSchema = object({ enabled: boolean() })

// Whether the client goes by its new rarities. Only an order depends on it, so any other answer is a no
export const companionRarityTagsDescriptor = {
  notFoundValue: false,
  parse: (content: unknown) => {
    return parseOrNull(RarityTagsSchema, content)?.enabled ?? false
  },
  path: RARITY_TAGS_PATH,
  queryKey: lcuQueryKey(RARITY_TAGS_PATH),
  staleTime: Infinity,
} satisfies LcuQueryDescriptor<boolean>

const LAST_ACQUIRED_PATH = `${TFT_SETTINGS_PATH}.tft_loadouts_sortByLastAcquired`

// Whether the client offers its "Last acquired" order. Only that depends on it, so any other answer is a no
export const companionLastAcquiredDescriptor = {
  notFoundValue: false,
  parse: (content: unknown) => {
    return parseOrNull(boolean(), content) ?? false
  },
  path: LAST_ACQUIRED_PATH,
  queryKey: lcuQueryKey(LAST_ACQUIRED_PATH),
  staleTime: Infinity,
} satisfies LcuQueryDescriptor<boolean>
