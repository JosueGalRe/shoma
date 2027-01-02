import {
  array,
  boolean,
  fallback,
  type InferInput,
  type InferOutput,
  literal,
  object,
  optional,
  pipe,
  string,
  transform,
  union,
} from 'valibot'

import { CellId, ChampionId, QueueId, SpellId, SummonerId } from '@/core/types/branded'

import { finiteNumber, parseObjectOrNull, parseOrNull, unknownArray, unknownRecord } from './base'
import { type EmoteLoadout, parseEmoteLoadout } from './cosmetics'

import type { AssertSchemaContract, SchemaContractViolations } from './schema-contract'
import type { LCUTypes } from '@shoma/protocol-contract'

const OptionalNumberSchema = fallback(optional(finiteNumber), undefined)
const OptionalStringSchema = fallback(optional(string()), undefined)
const OptionalBooleanSchema = fallback(optional(boolean()), undefined)
const NameVisibilityTypeSchema = union([literal('HIDDEN'), literal('PUBLIC'), literal('UNHIDDEN'), literal('VISIBLE')])
const OptionalNameVisibilityTypeSchema = fallback(optional(NameVisibilityTypeSchema), undefined)
const ChampionIdSchema = pipe(
  finiteNumber,
  transform((value) => {
    return ChampionId(value)
  }),
)
const OptionalChampionIdSchema = fallback(optional(ChampionIdSchema), undefined)
const CellIdSchema = pipe(
  finiteNumber,
  transform((value) => {
    return CellId(value)
  }),
)
const OptionalCellIdSchema = fallback(optional(CellIdSchema), undefined)
const QueueIdSchema = pipe(
  finiteNumber,
  transform((value) => {
    return QueueId(value)
  }),
)
const OptionalQueueIdSchema = fallback(optional(QueueIdSchema), undefined)
const SpellIdSchema = pipe(
  finiteNumber,
  transform((value) => {
    return SpellId(value)
  }),
)
const OptionalSpellIdSchema = fallback(optional(SpellIdSchema), undefined)
const SummonerIdSchema = pipe(
  finiteNumber,
  transform((value) => {
    return SummonerId(value)
  }),
)
const OptionalSummonerIdSchema = fallback(optional(SummonerIdSchema), undefined)

const RerollPointsSchema = object({
  currentPoints: OptionalNumberSchema,
  maxRolls: OptionalNumberSchema,
  numberOfRolls: OptionalNumberSchema,
  pointsCostToRoll: OptionalNumberSchema,
  pointsToReroll: OptionalNumberSchema,
})

const ChampSelectActionSchema = object({
  actorCellId: CellIdSchema,
  championId: ChampionIdSchema,
  completed: boolean(),
  id: finiteNumber,
  isAllyAction: OptionalBooleanSchema,
  isInProgress: OptionalBooleanSchema,
  type: union([literal('pick'), literal('ban'), literal('ten_bans_reveal')]),
})

const ChampSelectMemberSchema = object({
  assignedPosition: OptionalStringSchema,
  cellId: CellIdSchema,
  championId: ChampionIdSchema,
  championPickIntent: OptionalChampionIdSchema,
  displayName: OptionalStringSchema,
  gameName: OptionalStringSchema,
  internalName: OptionalStringSchema,
  isAutofilled: OptionalBooleanSchema,
  isHumanoid: OptionalBooleanSchema,
  nameVisibilityType: OptionalNameVisibilityTypeSchema,
  obfuscatedPuuid: OptionalStringSchema,
  obfuscatedSummonerId: OptionalNumberSchema,
  pickMode: OptionalNumberSchema,
  pickTurn: OptionalNumberSchema,
  playerAlias: OptionalStringSchema,
  puuid: OptionalStringSchema,
  selectedSkinId: OptionalNumberSchema,
  spell1Id: OptionalSpellIdSchema,
  spell2Id: OptionalSpellIdSchema,
  summonerId: OptionalSummonerIdSchema,
  tagLine: OptionalStringSchema,
  team: OptionalNumberSchema,
  wardSkinId: OptionalNumberSchema,
})

const ChampSelectBenchChampionSchema = object({
  championId: ChampionIdSchema,
  isPriority: OptionalBooleanSchema,
})

const ChampSelectTradeSchema = object({
  cellId: CellIdSchema,
  id: finiteNumber,
  state: union([
    literal('ACCEPTED'),
    literal('AVAILABLE'),
    literal('BUSY'),
    literal('CANCELLED'),
    literal('DECLINED'),
    literal('INVALID'),
    literal('RECEIVED'),
    literal('SENT'),
  ]),
})

const ChampSelectTimerSchema = object({
  adjustedTimeLeftInPhase: OptionalNumberSchema,
  internalNowInEpochMs: OptionalNumberSchema,
  isInfinite: OptionalBooleanSchema,
  phase: OptionalStringSchema,
  totalTimeInPhase: OptionalNumberSchema,
})

const ChampSelectSessionSchema = object({
  actions: array(array(ChampSelectActionSchema)),
  allowBattleBoost: OptionalBooleanSchema,
  allowDuplicatePicks: OptionalBooleanSchema,
  allowLockedEvents: OptionalBooleanSchema,
  allowPlayerPickSameChampion: OptionalBooleanSchema,
  allowRerolling: OptionalBooleanSchema,
  allowSkinSelection: OptionalBooleanSchema,
  allowSubsetChampionPicks: OptionalBooleanSchema,
  benchChampions: fallback(optional(array(ChampSelectBenchChampionSchema)), undefined),
  benchEnabled: OptionalBooleanSchema,
  disallowBanningTeammateHoveredChampions: OptionalBooleanSchema,
  // The client sends 0 without a game
  gameId: OptionalNumberSchema,
  gameMode: OptionalStringSchema,
  hasSimultaneousBans: OptionalBooleanSchema,
  hasSimultaneousPicks: OptionalBooleanSchema,
  isLegacyChampSelect: OptionalBooleanSchema,
  isSpectating: OptionalBooleanSchema,
  localPlayerCellId: OptionalCellIdSchema,
  lockedEventIndex: OptionalNumberSchema,
  mapId: OptionalNumberSchema,
  myTeam: array(ChampSelectMemberSchema),
  pickOrderSwaps: fallback(optional(array(ChampSelectTradeSchema)), undefined),
  positionSwaps: fallback(optional(array(ChampSelectTradeSchema)), undefined),
  queueId: OptionalQueueIdSchema,
  rerollsRemaining: OptionalNumberSchema,
  showQuitButton: OptionalBooleanSchema,
  skipChampionSelect: OptionalBooleanSchema,
  theirTeam: array(ChampSelectMemberSchema),
  timer: ChampSelectTimerSchema,
  trades: fallback(optional(array(ChampSelectTradeSchema)), undefined),
})

export type RerollPoints = InferOutput<typeof RerollPointsSchema>
export type ChampSelectSession = InferOutput<typeof ChampSelectSessionSchema>
export type ChampSelectTrade = InferOutput<typeof ChampSelectTradeSchema>

const WardSkinSchema = object({
  description: OptionalStringSchema,
  id: finiteNumber,
  name: OptionalStringSchema,
  ownership: fallback(optional(object({ owned: boolean() })), undefined),
  wardImagePath: OptionalStringSchema,
  wardShadowImagePath: OptionalStringSchema,
})

export type WardSkin = InferOutput<typeof WardSkinSchema>

export function parseChampionIdArray(content: unknown): InferOutput<typeof ChampionIdSchema>[] {
  return (parseOrNull(unknownArray, content) ?? []).flatMap((entry): InferOutput<typeof ChampionIdSchema>[] => {
    const parsed = parseOrNull(ChampionIdSchema, entry, 'ChampionId')

    return parsed === null ? [] : [parsed]
  })
}

// The ward skins the player can take into a game: the ones they own, and the default one (id 0), which nobody owns
export function parseWardSkins(content: unknown): WardSkin[] {
  return (parseOrNull(unknownArray, content) ?? []).flatMap((entry): WardSkin[] => {
    const parsed = parseObjectOrNull(WardSkinSchema, entry)

    return parsed && (parsed.id === 0 || parsed.ownership?.owned !== false) ? [parsed] : []
  })
}

const AccountLoadoutSchema = object({ id: string(), loadout: unknownRecord })
const WardSkinSlotSchema = object({ itemId: finiteNumber })

export interface AccountLoadout {
  // Null when any of them didn't come, or can't be read
  emotes: EmoteLoadout | null
  id: string
  // Null when the account never picked one, which the client reads as its first ward skin
  wardSkinId: number | null
}

// The account's loadout, where the client keeps the ward skin and the emotes taken into games; champ select's own
// WardSkinId stays -1
export function parseAccountLoadout(content: unknown): AccountLoadout | null {
  const parsed = parseObjectOrNull(AccountLoadoutSchema, parseOrNull(unknownArray, content)?.[0])

  return parsed
    ? {
        emotes: parseEmoteLoadout(parsed.loadout),
        id: parsed.id,
        wardSkinId: parseObjectOrNull(WardSkinSlotSchema, parsed.loadout.WARD_SKIN_SLOT)?.itemId || null,
      }
    : null
}

export function parsePickableSkinIds(content: unknown): number[] {
  return (parseOrNull(unknownArray, content) ?? []).flatMap((entry): number[] => {
    const parsed = parseOrNull(finiteNumber, entry, 'PickableSkinId')

    return parsed === null ? [] : [parsed]
  })
}

export function parseRerollPoints(content: unknown): RerollPoints | null {
  return parseObjectOrNull(RerollPointsSchema, content)
}

export function parseChampSelectSession(content: unknown): ChampSelectSession | null {
  return parseObjectOrNull(ChampSelectSessionSchema, content, 'ChampSelectSession')
}

// Contracts with the generated LCU schema; see ./schema-contract
export type RerollPointsSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof RerollPointsSchema>, LCUTypes.LolSummonerSummonerRerollPoints>
>

export type ChampSelectActionSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof ChampSelectActionSchema>, LCUTypes.TeamBuilderDirect_ChampSelectAction>
>

// Allowed: never present in the 460 live-captured members (tests/fixtures); drop with the redesign
export type ChampSelectMemberSchemaContract = AssertSchemaContract<
  SchemaContractViolations<
    InferInput<typeof ChampSelectMemberSchema>,
    LCUTypes.TeamBuilderDirect_ChampSelectPlayerSelection,
    'displayName'
  >
>

export type ChampSelectBenchChampionSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof ChampSelectBenchChampionSchema>, LCUTypes.TeamBuilderDirect_BenchChampion>
>

export type ChampSelectTradeSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof ChampSelectTradeSchema>, LCUTypes.TeamBuilderDirect_ChampSelectSwapContract>
>

export type ChampSelectTimerSchemaContract = AssertSchemaContract<
  SchemaContractViolations<
    InferInput<typeof ChampSelectTimerSchema>,
    LCUTypes.TeamBuilderDirect_TeambuilderDirectTypes_ChampSelectTimer
  >
>

// Allowed: never present in the 46 live-captured sessions; drop with the redesign
export type ChampSelectSessionSchemaContract = AssertSchemaContract<
  SchemaContractViolations<
    InferInput<typeof ChampSelectSessionSchema>,
    LCUTypes.TeamBuilderDirect_ChampSelectSession,
    'gameMode' | 'mapId'
  >
>

export type WardSkinSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof WardSkinSchema>, LCUTypes.LolCollectionsCollectionsWardSkin>
>
