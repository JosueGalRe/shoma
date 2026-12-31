import ky from 'ky'
import { array, fallback, object, string } from 'valibot'

import { COMMUNITY_DRAGON_BASE_URL } from '@/core/http/ddragon/fetchers'
import { finiteNumber, parseObjectOrNull, parseOrNull, unknownArray } from '@/core/lcu/parsers/base'
import { type ChampionAbilities, parseChampionAbilities } from '@/core/lcu/parsers/champion-abilities'
import { resolveCdragonLocale } from '@/i18n/locales'

import type {
  LocalizedMapCopy,
  LocalizedPerkCopy,
  LocalizedPerkStyleCopy,
  LocalizedQueueCopy,
  LocalizedSpellCopy,
} from './cdragon-types'

const HTTP_TIMEOUT_MS = 10_000

const cdragonClient = ky.create({
  prefix: COMMUNITY_DRAGON_BASE_URL,
  retry: {
    limit: 1,
    methods: ['get'],
    statusCodes: [408, 429, 500, 502, 503, 504],
  },
  timeout: HTTP_TIMEOUT_MS,
})

const QueueEntrySchema = object({
  description: fallback(string(), ''),
  id: finiteNumber,
  name: fallback(string(), ''),
  shortName: fallback(string(), ''),
})

const MapEntrySchema = object({
  description: fallback(string(), ''),
  id: finiteNumber,
  name: fallback(string(), ''),
})

const SpellEntrySchema = object({
  description: fallback(string(), ''),
  id: finiteNumber,
  name: fallback(string(), ''),
})

const PerkEntrySchema = object({
  id: finiteNumber,
  longDesc: fallback(string(), ''),
  name: fallback(string(), ''),
  recommendationDescriptor: fallback(string(), ''),
  shortDesc: fallback(string(), ''),
})

const PerkStyleEntrySchema = object({
  id: finiteNumber,
  name: fallback(string(), ''),
})

const PerkStylesPayloadSchema = object({
  styles: array(PerkStyleEntrySchema),
})

function localizedGameDataPath(language: string, resource: string): string {
  const locale = resolveCdragonLocale(language)

  return `latest/plugins/rcp-be-lol-game-data/global/${locale}/v1/${resource}`
}

export function parseLocalizedQueues(payload: unknown): Map<number, LocalizedQueueCopy> {
  return new Map(
    (parseOrNull(unknownArray, payload) ?? []).flatMap((entry) => {
      const parsed = parseObjectOrNull(QueueEntrySchema, entry)

      return parsed ? [[parsed.id, parsed] as const] : []
    }),
  )
}

export function parseLocalizedMaps(payload: unknown): Map<number, LocalizedMapCopy> {
  return new Map(
    (parseOrNull(unknownArray, payload) ?? []).flatMap((entry) => {
      const parsed = parseObjectOrNull(MapEntrySchema, entry)

      return parsed ? [[parsed.id, parsed] as const] : []
    }),
  )
}

export function parseLocalizedSummonerSpells(payload: unknown): Map<number, LocalizedSpellCopy> {
  return new Map(
    (parseOrNull(unknownArray, payload) ?? []).flatMap((entry) => {
      const parsed = parseObjectOrNull(SpellEntrySchema, entry)

      return parsed ? [[parsed.id, parsed] as const] : []
    }),
  )
}

export function parseLocalizedPerks(payload: unknown): Map<number, LocalizedPerkCopy> {
  return new Map(
    (parseOrNull(unknownArray, payload) ?? []).flatMap((entry) => {
      const parsed = parseObjectOrNull(PerkEntrySchema, entry)

      return parsed ? [[parsed.id, parsed] as const] : []
    }),
  )
}

export function parseLocalizedPerkStyles(payload: unknown): Map<number, LocalizedPerkStyleCopy> {
  const root = parseObjectOrNull(PerkStylesPayloadSchema, payload)

  if (!root) {
    return new Map()
  }

  return new Map(
    root.styles.map((style) => {
      return [style.id, style] as const
    }),
  )
}

async function fetchJsonOrNull(path: string): Promise<unknown> {
  try {
    return await cdragonClient.get(path).json<unknown>()
  } catch {
    return null
  }
}

export async function getLocalizedQueues(language: string): Promise<Map<number, LocalizedQueueCopy>> {
  const payload = await fetchJsonOrNull(localizedGameDataPath(language, 'queues.json'))

  return parseLocalizedQueues(payload)
}

export async function getLocalizedMaps(language: string): Promise<Map<number, LocalizedMapCopy>> {
  const payload = await fetchJsonOrNull(localizedGameDataPath(language, 'maps.json'))

  return parseLocalizedMaps(payload)
}

export async function getLocalizedSummonerSpells(language: string): Promise<Map<number, LocalizedSpellCopy>> {
  const payload = await fetchJsonOrNull(localizedGameDataPath(language, 'summoner-spells.json'))

  return parseLocalizedSummonerSpells(payload)
}

export async function getLocalizedPerks(language: string): Promise<Map<number, LocalizedPerkCopy>> {
  const payload = await fetchJsonOrNull(localizedGameDataPath(language, 'perks.json'))

  return parseLocalizedPerks(payload)
}

export async function getLocalizedPerkStyles(language: string): Promise<Map<number, LocalizedPerkStyleCopy>> {
  const payload = await fetchJsonOrNull(localizedGameDataPath(language, 'perkstyles.json'))

  return parseLocalizedPerkStyles(payload)
}

export async function getLocalizedChampionAbilities(championId: number, language: string): Promise<ChampionAbilities | null> {
  if (!Number.isFinite(championId) || championId <= 0) {
    return null
  }

  const payload = await fetchJsonOrNull(localizedGameDataPath(language, `champions/${championId}.json`))

  return parseChampionAbilities(payload)
}
