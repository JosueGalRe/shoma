import {
  boolean,
  fallback,
  type InferInput,
  type InferOutput,
  nullable,
  object,
  optional,
  pipe,
  string,
  transform,
} from 'valibot'

import { InvitationId } from '@/core/types/branded'

import { finiteNumber, parseObjectOrNull, parseOrNull, unknownArray } from './base'

import type { AssertSchemaContract, SchemaContractViolations } from './schema-contract'
import type { LCUTypes } from '@shoma/protocol-contract'

const OptionalStringSchema = fallback(optional(string()), undefined)
const OptionalNumberSchema = fallback(optional(finiteNumber), undefined)
const InvitationIdSchema = pipe(
  string(),
  transform((value) => {
    return InvitationId(value)
  }),
)

const GameConfigSchema = object({
  gameMode: OptionalStringSchema,
  mapId: OptionalNumberSchema,
  queueId: OptionalNumberSchema,
})

const InviteRecordSchema = object({
  canAcceptInvitation: optional(boolean()),
  fromDisplayName: OptionalStringSchema,
  fromName: OptionalStringSchema,
  fromSummonerName: OptionalStringSchema,
  gameConfig: fallback(optional(GameConfigSchema), undefined),
  gameMode: OptionalStringSchema,
  id: OptionalStringSchema,
  invitationId: OptionalStringSchema,
  inviteId: OptionalStringSchema,
  inviterName: OptionalStringSchema,
  mapId: OptionalNumberSchema,
  queueId: OptionalNumberSchema,
  state: optional(string()),
})

const InviteSchema = object({
  gameMode: nullable(string()),
  id: InvitationIdSchema,
  inviterName: nullable(string()),
  mapId: nullable(finiteNumber),
  queueId: nullable(finiteNumber),
})

export type Invite = InferOutput<typeof InviteSchema>

type InviteRecord = InferOutput<typeof InviteRecordSchema>

function readTrimmedString(value: string | undefined): string | null {
  const trimmed = value?.trim()

  return trimmed || null
}

function readInviterName(record: InviteRecord): string | null {
  return (
    readTrimmedString(record.inviterName) ??
    readTrimmedString(record.fromSummonerName) ??
    readTrimmedString(record.fromDisplayName) ??
    readTrimmedString(record.fromName)
  )
}

function readInviteId(record: InviteRecord): string | null {
  return readTrimmedString(record.id) ?? readTrimmedString(record.invitationId) ?? readTrimmedString(record.inviteId)
}

function toInvite(value: unknown): Invite | null {
  const record = parseObjectOrNull(InviteRecordSchema, value)

  if (!record || record.canAcceptInvitation === false || (record.state !== undefined && record.state !== 'Pending')) {
    return null
  }

  const id = readInviteId(record)

  if (!id) {
    return null
  }

  return {
    gameMode: readTrimmedString(record.gameMode) ?? readTrimmedString(record.gameConfig?.gameMode),
    id: InvitationId(id),
    inviterName: readInviterName(record),
    mapId: record.gameConfig?.mapId ?? record.mapId ?? null,
    queueId: record.gameConfig?.queueId ?? record.queueId ?? null,
  }
}

export function parseInvites(content: unknown): Invite[] {
  return (parseOrNull(unknownArray, content) ?? []).flatMap((value) => {
    const invite = toInvite(value)

    return invite ? [invite] : []
  })
}

// Contracts with the generated LCU schema; see ./schema-contract
// Allowed: legacy aliases with no live capture backing them; real fields are invitationId, fromSummonerName and gameConfig
export type InviteSchemaContract = AssertSchemaContract<
  SchemaContractViolations<
    InferInput<typeof InviteRecordSchema>,
    LCUTypes.LolLobbyReceivedInvitationDto,
    'fromDisplayName' | 'fromName' | 'gameMode' | 'id' | 'inviteId' | 'inviterName' | 'mapId' | 'queueId'
  >
>

export type InviteGameConfigSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof GameConfigSchema>, LCUTypes.LolLobbyReceivedInvitationGameConfigDto>
>
