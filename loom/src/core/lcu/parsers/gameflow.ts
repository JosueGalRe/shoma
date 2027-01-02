import { boolean, fallback, type InferInput, type InferOutput, object, optional, string } from 'valibot'

import { finiteNumber, parseObjectOrNull } from './base'

import type { AssertSchemaContract, SchemaContractViolations } from './schema-contract'
import type { LCUTypes } from '@shoma/protocol-contract'

const GameflowQueueSchema = object({
  gameMode: fallback(optional(string()), undefined),
  id: finiteNumber,
  mapId: fallback(optional(finiteNumber), undefined),
})

const GameflowGameDataSchema = object({
  gameId: fallback(optional(finiteNumber), undefined),
  queue: fallback(optional(GameflowQueueSchema), undefined),
})

const GameflowMapSchema = object({
  id: finiteNumber,
  properties: fallback(optional(object({ suppressRunesMasteriesPerks: fallback(optional(boolean()), undefined) })), undefined),
})

const GameflowSessionSchema = object({
  gameData: fallback(optional(GameflowGameDataSchema), undefined),
  map: fallback(optional(GameflowMapSchema), undefined),
  phase: fallback(optional(string()), undefined),
})

export interface GameflowSession {
  // 0 before the game has one; entering champ select, still the last game's for a moment
  gameId: number | null
  // `suppressesRunes`: the client hides its rune tools there, as in Mayhem
  map: { id: number; suppressesRunes: boolean } | null
  // Null when it doesn't say
  phase: string | null
  // The game's; the lobby that had it is gone once the game starts
  queue: InferOutput<typeof GameflowQueueSchema> | null
}

export function parseGameflowSession(content: unknown): GameflowSession | null {
  const session = parseObjectOrNull(GameflowSessionSchema, content, 'GameflowSession')

  if (!session) {
    return null
  }

  const { gameData, map, phase = null } = session

  return {
    gameId: gameData?.gameId ?? null,
    map: map ? { id: map.id, suppressesRunes: map.properties?.suppressRunesMasteriesPerks === true } : null,
    phase,
    queue: gameData?.queue ?? null,
  }
}

// Contracts with the generated LCU schema; see ./schema-contract
export type GameflowQueueSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof GameflowQueueSchema>, LCUTypes.LolGameflowQueue>
>
export type GameflowMapSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof GameflowMapSchema>, LCUTypes.LolGameflowGameflowGameMap>
>
export type GameflowGameDataSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof GameflowGameDataSchema>, LCUTypes.LolGameflowGameflowGameData>
>
export type GameflowSessionSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof GameflowSessionSchema>, LCUTypes.LolGameflowGameflowSession>
>
