import {
  fallback,
  type InferInput,
  type InferOutput,
  integer,
  minValue,
  nonEmpty,
  number,
  object,
  optional,
  picklist,
  pipe,
  record,
  string,
  toLowerCase,
} from 'valibot'

import { parseObjectOrNull, parseOrNull, unknownArray } from './base'

import type { AssertSchemaContract, SchemaContractViolations } from './schema-contract'
import type { LCUTypes } from '@shoma/protocol-contract'

const RankedEntrySchema = object({
  tier: pipe(
    string(),
    toLowerCase(),
    picklist(['iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond', 'master', 'grandmaster', 'challenger']),
  ),
})

const SummonerRegaliaSchema = object({
  crestType: picklist(['prestige', 'ranked', 'none']),
  highestRankedEntry: fallback(optional(RankedEntrySchema), undefined),
  selectedPrestigeCrest: optional(pipe(number(), integer(), minValue(0))),
  summonerLevel: optional(pipe(number(), integer(), minValue(0))),
})

export type SummonerRegalia = InferOutput<typeof SummonerRegaliaSchema>
export type RankedTier = InferOutput<typeof RankedEntrySchema>['tier']

export function parseSummonerRegalia(content: unknown): SummonerRegalia | null {
  return parseObjectOrNull(SummonerRegaliaSchema, content, 'SummonerRegalia')
}

// The challenges summary supplies the banner and the challenge tokens
export interface PlayerRegalia {
  bannerId: string | null
  tokenIconPaths: string[]
}

// A player who never set them sends an empty bannerId and no tokens
const PlayerSummarySchema = object({
  bannerId: fallback(optional(pipe(string(), nonEmpty())), undefined),
  topChallenges: fallback(optional(unknownArray), undefined),
})

const TopChallengeSchema = object({
  currentLevel: string(),
  levelToIconPath: record(string(), string()),
})

const RegaliaSchema = object({
  assetPath: string(),
  id: string(),
  regaliaType: string(),
})

export function parsePlayerRegalia(content: unknown): PlayerRegalia | null {
  const summary = parseObjectOrNull(PlayerSummarySchema, content, 'PlayerRegalia')

  if (!summary) {
    return null
  }

  return {
    bannerId: summary.bannerId ?? null,
    tokenIconPaths: (summary.topChallenges ?? []).flatMap((entry) => {
      const challenge = parseObjectOrNull(TopChallengeSchema, entry, 'PlayerRegalia')
      const iconPath = challenge?.levelToIconPath[challenge.currentLevel]

      return iconPath ? [iconPath] : []
    }),
  }
}

// Game data's regalia.json: each banner's art by its id
export function parseBannerSkins(content: unknown): Record<string, string> {
  return Object.fromEntries(
    (parseOrNull(unknownArray, content) ?? []).flatMap((entry): [string, string][] => {
      const regalia = parseObjectOrNull(RegaliaSchema, entry)

      return regalia?.regaliaType === 'kBanner' ? [[regalia.id, regalia.assetPath]] : []
    }),
  )
}

// Contracts with the generated LCU schema; see ./schema-contract
export type SummonerRegaliaSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof SummonerRegaliaSchema>, LCUTypes.LolRegaliaRegalia>
>

export type RankedEntrySchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof RankedEntrySchema>, LCUTypes.LolRegaliaRegaliaRankedEntry>
>

export type PlayerSummarySchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof PlayerSummarySchema>, LCUTypes.LolChallengesUIPlayerSummary>
>

export type TopChallengeSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof TopChallengeSchema>, LCUTypes.LolChallengesUIChallenge>
>
