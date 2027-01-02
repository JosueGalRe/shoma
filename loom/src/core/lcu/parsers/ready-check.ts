import { type InferInput, type InferOutput, object, picklist, string } from 'valibot'

import { finiteNumber, parseObjectOrNull } from './base'

import type { AssertSchemaContract, SchemaContractViolations } from './schema-contract'
import type { LCUTypes } from '@shoma/protocol-contract'

// Whole or not at all: part of one would say it's still open to answers
const ReadyCheckSnapshotSchema = object({
  playerResponse: picklist(['None', 'Accepted', 'Declined']),
  state: string(),
  timer: finiteNumber,
})

export type ReadyCheckSnapshot = InferOutput<typeof ReadyCheckSnapshotSchema>

export function parseReadyCheck(content: unknown): ReadyCheckSnapshot | null {
  return parseObjectOrNull(ReadyCheckSnapshotSchema, content, 'ReadyCheck')
}

// Contracts with the generated LCU schema; see ./schema-contract
export type ReadyCheckSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof ReadyCheckSnapshotSchema>, LCUTypes.LolMatchmakingMatchmakingReadyCheckResource>
>
