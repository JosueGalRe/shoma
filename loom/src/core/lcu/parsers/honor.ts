import { boolean, fallback, type InferInput, object, optional, string } from 'valibot'

import { finiteNumber, parseObjectOrNull, parseOrNull, unknownArray } from './base'

import type { AssertSchemaContract, SchemaContractViolations } from './schema-contract'
import type { LobbyRole } from '@/features/lobby/lobby-store'
import type { LCUTypes } from '@shoma/protocol-contract'

export type HonorLaneRole = Extract<LobbyRole, 'BOTTOM' | 'JUNGLE' | 'MIDDLE' | 'TOP' | 'UTILITY'>

export interface HonorCandidate {
  botPlayer: boolean
  championId: number
  championName: string
  gameName: string
  puuid: string
  role: HonorLaneRole | null
  skinSplashPath: string
  summonerId: number | null
  summonerName: string
}

export interface HonoredPlayerEntry {
  honorType: string
  recipientPuuid: string
}

export interface HonorBallot {
  eligibleAllies: HonorCandidate[]
  eligibleOpponents: HonorCandidate[]
  gameId: number
  honoredPlayers: HonoredPlayerEntry[]
  totalVotes: number
}

export interface HonorConfig {
  enabled: boolean
  secondsToVote: number
}

export interface SummonerLookupName {
  gameName: string
  summonerName: string
  tagLine: string
}

export const DEFAULT_HONOR_SECONDS_TO_VOTE = 40
export const MAX_HONOR_VOTE_PIPS = 4

const OptionalStringSchema = fallback(optional(string()), undefined)
const OptionalBooleanSchema = fallback(optional(boolean()), undefined)
const OptionalNumberSchema = fallback(optional(finiteNumber), undefined)

const HonorCandidateSchema = object({
  botPlayer: OptionalBooleanSchema,
  championId: OptionalNumberSchema,
  championName: OptionalStringSchema,
  gameName: OptionalStringSchema,
  puuid: OptionalStringSchema,
  role: OptionalStringSchema,
  skinSplashPath: OptionalStringSchema,
  summonerId: OptionalNumberSchema,
  summonerName: OptionalStringSchema,
})

const HonoredPlayerSchema = object({
  honorType: OptionalStringSchema,
  recipientPuuid: OptionalStringSchema,
})

const VotePoolSchema = object({
  votes: OptionalNumberSchema,
})

const HonorBallotSchema = object({
  eligibleAllies: fallback(optional(unknownArray), undefined),
  eligibleOpponents: fallback(optional(unknownArray), undefined),
  gameId: OptionalNumberSchema,
  honoredPlayers: fallback(optional(unknownArray), undefined),
  votePool: fallback(optional(VotePoolSchema), undefined),
})

const HonorConfigSchema = object({
  Enabled: OptionalBooleanSchema,
  SecondsToVote: OptionalNumberSchema,
})

const SummonerByPuuidSchema = object({
  displayName: OptionalStringSchema,
  gameName: OptionalStringSchema,
  tagLine: OptionalStringSchema,
})

function parseHonorRole(role: string | undefined): HonorLaneRole | null {
  switch (role?.trim().toUpperCase()) {
    case 'TOP': {
      return 'TOP'
    }
    case 'JUNGLE': {
      return 'JUNGLE'
    }
    case 'MIDDLE':
    case 'MID': {
      return 'MIDDLE'
    }
    case 'BOTTOM':
    case 'BOT': {
      return 'BOTTOM'
    }
    case 'UTILITY':
    case 'SUPPORT': {
      return 'UTILITY'
    }
    default: {
      return null
    }
  }
}

function parseCandidateList(items: readonly unknown[] | undefined): HonorCandidate[] {
  if (!items) {
    return []
  }

  const candidates: HonorCandidate[] = []

  for (const item of items) {
    const parsed = parseObjectOrNull(HonorCandidateSchema, item)

    if (parsed && parsed.puuid && parsed.puuid.trim().length > 0) {
      candidates.push({
        botPlayer: parsed.botPlayer === true,
        championId: parsed.championId ?? 0,
        championName: parsed.championName?.trim() ?? '',
        gameName: parsed.gameName?.trim() ?? '',
        puuid: parsed.puuid.trim(),
        role: parseHonorRole(parsed.role),
        skinSplashPath: parsed.skinSplashPath?.trim() ?? '',
        summonerId: parsed.summonerId ?? null,
        summonerName: parsed.summonerName?.trim() ?? '',
      })
    }
  }

  return candidates
}

function parseHonoredPlayers(items: readonly unknown[] | undefined): HonoredPlayerEntry[] {
  if (!items) {
    return []
  }

  const entries: HonoredPlayerEntry[] = []

  for (const item of items) {
    const parsed = parseObjectOrNull(HonoredPlayerSchema, item)

    if (parsed && parsed.recipientPuuid && parsed.recipientPuuid.trim().length > 0) {
      entries.push({
        honorType: parsed.honorType?.trim() || 'HEART',
        recipientPuuid: parsed.recipientPuuid.trim(),
      })
    }
  }

  return entries
}

export function parseHonorBallot(content: unknown): HonorBallot | null {
  const parsed = parseObjectOrNull(HonorBallotSchema, content)

  if (!parsed) {
    return null
  }

  const eligibleAllies = parseCandidateList(parsed.eligibleAllies)
  const eligibleOpponents = parseCandidateList(parsed.eligibleOpponents)

  if (eligibleAllies.length === 0 && eligibleOpponents.length === 0) {
    return null
  }

  const honoredPlayers = parseHonoredPlayers(parsed.honoredPlayers)
  const rawVotes = parsed.votePool?.votes
  const totalVotes =
    typeof rawVotes === 'number' && rawVotes > 0
      ? Math.min(Math.floor(rawVotes), MAX_HONOR_VOTE_PIPS)
      : Math.max(1, honoredPlayers.length)

  return {
    eligibleAllies,
    eligibleOpponents,
    gameId: parsed.gameId ?? 0,
    honoredPlayers,
    totalVotes,
  }
}

export function parseHonorConfig(content: unknown): HonorConfig {
  const parsed = parseObjectOrNull(HonorConfigSchema, content)
  const rawSeconds = parsed?.SecondsToVote

  return {
    enabled: parsed?.Enabled !== false,
    secondsToVote: typeof rawSeconds === 'number' && rawSeconds > 0 ? Math.floor(rawSeconds) : DEFAULT_HONOR_SECONDS_TO_VOTE,
  }
}

export function parseSummonerByPuuid(content: unknown): SummonerLookupName | null {
  const parsed = parseOrNull(SummonerByPuuidSchema, content)

  if (!parsed) {
    return null
  }

  const gameName = parsed.gameName?.trim() ?? ''
  const summonerName = parsed.displayName?.trim() ?? ''
  const tagLine = parsed.tagLine?.trim() ?? ''

  if (!gameName && !summonerName) {
    return null
  }

  return { gameName, summonerName, tagLine }
}

// Contracts with the generated LCU schema; see ./schema-contract
export type HonorCandidateSchemaContract = AssertSchemaContract<
  // `gameName` is accepted as an optional extra when present on synthetic or future ballots
  SchemaContractViolations<InferInput<typeof HonorCandidateSchema>, LCUTypes.LolHonorV2EligiblePlayer, 'gameName'>
>
export type HonoredPlayerSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof HonoredPlayerSchema>, LCUTypes.LolHonorV2ApiHonorPlayerServerRequestV3>
>
export type VotePoolSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof VotePoolSchema>, LCUTypes.LolHonorV2VotePool>
>
export type HonorBallotSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof HonorBallotSchema>, LCUTypes.LolHonorV2Ballot>
>
export type HonorConfigSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof HonorConfigSchema>, LCUTypes.LolHonorV2HonorConfig>
>
export type SummonerByPuuidSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof SummonerByPuuidSchema>, LCUTypes.LolSummonerSummoner>
>
