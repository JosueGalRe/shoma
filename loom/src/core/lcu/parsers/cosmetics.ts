import {
  array,
  boolean,
  fallback,
  type InferInput,
  type InferOutput,
  integer,
  literal,
  number,
  object,
  optional,
  pipe,
  record,
  string,
  union,
} from 'valibot'

import { finiteNumber, parseObjectOrNull, parseOrNull, unknownArray, unknownRecord } from './base'

import type { AssertSchemaContract, SchemaContractViolations } from './schema-contract'
import type { LCUTypes } from '@shoma/protocol-contract'

// The client's EMOTE_SLOTS (rcp-fe-lol-collections), in its order
export const EMOTE_WHEEL_SLOTS = [
  'EMOTES_WHEEL_CENTER',
  'EMOTES_WHEEL_UPPER',
  'EMOTES_WHEEL_RIGHT',
  'EMOTES_WHEEL_UPPER_RIGHT',
  'EMOTES_WHEEL_UPPER_LEFT',
  'EMOTES_WHEEL_LOWER',
  'EMOTES_WHEEL_LEFT',
  'EMOTES_WHEEL_LOWER_RIGHT',
  'EMOTES_WHEEL_LOWER_LEFT',
] as const
export const EMOTE_REACTION_SLOTS = ['EMOTES_START', 'EMOTES_FIRST_BLOOD', 'EMOTES_ACE', 'EMOTES_VICTORY'] as const
export const EMOTE_SLOTS = [...EMOTE_WHEEL_SLOTS, ...EMOTE_REACTION_SLOTS] as const

export type EmoteSlot = (typeof EMOTE_SLOTS)[number]
export type EmoteLoadout = Record<EmoteSlot, number>

// What the client writes in a slot with nothing
export const EMPTY_EMOTE_ID = -1

const itemId = pipe(number(), integer())
const EmoteSlotSchema = object({ itemId })

export function isEmoteSlot(key: string): key is EmoteSlot {
  return EMOTE_SLOTS.some((slot) => {
    return slot === key
  })
}

// The account's emotes, all 13 or none: they're written together, so one that didn't come, or that can't be read, would be
// Cleared by the next save. 0 is empty too, as the client reads it
export function parseEmoteLoadout(loadout: Record<string, unknown>): EmoteLoadout | null {
  const slots: Partial<EmoteLoadout> = {}

  for (const slot of EMOTE_SLOTS) {
    const parsed = parseObjectOrNull(EmoteSlotSchema, loadout[slot])

    if (!parsed) {
      return null
    }

    slots[slot] = parsed.itemId || EMPTY_EMOTE_ID
  }

  return isWholeLoadout(slots) ? slots : null
}

function isWholeLoadout(slots: Partial<EmoteLoadout>): slots is EmoteLoadout {
  return EMOTE_SLOTS.every((slot) => {
    return slots[slot] !== undefined
  })
}

const CatalogEmoteSchema = object({
  imagePath: fallback(string(), ''),
  itemId,
  name: fallback(string(), ''),
  // Without one, the player only sees it in the store
  ownershipType: fallback(
    optional(union([literal('F2P'), literal('LOYALTY'), literal('OWNED'), literal('RENTED')])),
    undefined,
  ),
  purchaseDate: fallback(finiteNumber, 0),
  releaseDate: fallback(finiteNumber, 0),
  taggedChampionsIds: fallback(array(finiteNumber), []),
})

export type CatalogEmote = InferOutput<typeof CatalogEmoteSchema>

export function parseEmoteCatalog(content: unknown): CatalogEmote[] | null {
  return (
    parseOrNull(unknownArray, content)?.flatMap((row) => {
      return parseObjectOrNull(CatalogEmoteSchema, row) ?? []
    }) ?? null
  )
}

const CompanionLevelSchema = object({
  TFTRarity: fallback(string(), ''),
  contentId: string(),
  description: fallback(string(), ''),
  itemId,
  level: fallback(finiteNumber, 1),
  loadoutsIcon: fallback(string(), ''),
  loyalty: fallback(boolean(), false),
  name: string(),
  owned: boolean(),
  purchaseDate: fallback(string(), ''),
  rarityValue: fallback(finiteNumber, 0),
})

const CompanionSchema = object({
  ...CompanionLevelSchema.entries,
  upgrades: fallback(array(CompanionLevelSchema), []),
})

const CompanionGroupSchema = object({
  groupId: finiteNumber,
  groupName: string(),
  items: array(CompanionSchema),
  // When the player got the last of them, 0 for none
  purchaseDate: fallback(finiteNumber, 0),
})

const CompanionInventorySchema = object({
  defaultItemId: itemId,
  groups: array(CompanionGroupSchema),
  // Its itemId is 0 with none
  selectedLoadoutItem: object({
    itemId,
    loadoutsIcon: fallback(string(), ''),
    name: fallback(string(), ''),
  }),
})

export type CompanionLevel = InferOutput<typeof CompanionLevelSchema>
export type Companion = InferOutput<typeof CompanionSchema>
export type CompanionGroup = InferOutput<typeof CompanionGroupSchema>
export type CompanionInventory = InferOutput<typeof CompanionInventorySchema>

export function parseCompanionInventory(content: unknown): CompanionInventory | null {
  return parseObjectOrNull(CompanionInventorySchema, content)
}

const DisabledContentSchema = record(string(), unknownRecord)
const ContentIdsSchema = object({ contentIds: array(string()) })

// The companions each queue leaves out, by contentId. A queue it doesn't name leaves out none; one it names but can't be
// Read makes the whole of it unknown
export function parseDisabledContent(content: unknown): Record<string, string[]> | null {
  const queues = parseObjectOrNull(DisabledContentSchema, content)

  if (!queues) {
    return null
  }

  const disabled: Record<string, string[]> = {}

  for (const [queueId, entry] of Object.entries(queues)) {
    const parsed = parseObjectOrNull(ContentIdsSchema, entry)

    if (!parsed) {
      return null
    }

    disabled[queueId] = parsed.contentIds
  }

  return disabled
}

// A switch of the client's platform config, which comes as a boolean or as its text
export function parseConfigSwitch(content: unknown): boolean | null {
  if (typeof content === 'string') {
    const text = content.toLowerCase()

    return text === 'true' || text === 'false' ? text === 'true' : null
  }

  return typeof content === 'boolean' ? content : null
}

// Contracts with the generated LCU schema; see ./schema-contract
export type CatalogEmoteSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof CatalogEmoteSchema>, LCUTypes.LolCatalogCatalogPluginItem>
>
export type CompanionSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof CompanionSchema>, LCUTypes.LolCosmeticsCosmeticsCompanionViewModel>
>
export type CompanionGroupSchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof CompanionGroupSchema>, LCUTypes.LolCosmeticsCompanionsGroupViewModel>
>
export type CompanionInventorySchemaContract = AssertSchemaContract<
  SchemaContractViolations<InferInput<typeof CompanionInventorySchema>, LCUTypes.LolCosmeticsCompanionsGroupedViewModel>
>
