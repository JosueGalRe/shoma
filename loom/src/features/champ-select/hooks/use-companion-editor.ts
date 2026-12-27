import { useQuery } from '@tanstack/react-query'

import {
  companionInventoryDescriptor,
  companionPickerDescriptor,
  createLcuQueryOptions,
  disabledCompanionsDescriptor,
} from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import {
  type CompanionDecision,
  readSelectedCompanionId,
  saveCompanion,
  type SaveOutcome,
  type SaveProblem,
} from '../account-save'
import { canChangeLoadout, hasLoadout, supportsCompanions } from '../loadout-access'
import { readSaveTarget } from '../save-context'

import { useAccountDraft } from './use-account-draft'
import { useAccountSave } from './use-account-save'
import { useFollowedLcu } from './use-followed-lcu'

import type { UseChampSelectResult } from './use-champ-select'
import type { ChampSelectContextIds } from './use-champ-select-context'
import type { CompanionInventory } from '@/core/lcu/parsers/cosmetics'

export interface CompanionEditor {
  // Null while there's nothing to save, or it can't be
  decide: () => CompanionDecision | null
  // The content the queue leaves out, none itself too. Null while unknown, and nothing can be taken
  disabledIds: ReadonlySet<string> | null
  discard: () => void
  hasError: boolean
  inventory: CompanionInventory | null
  isChanged: boolean
  // Whether the client has a companion picker in this champ select, and for this player
  isEnabled: boolean
  // Whether the client said whose account it is and that it's the one in the game, without which nothing is saved
  isKnown: boolean
  isLoading: boolean
  // Whether nothing says it's of another mode
  isModeClear: boolean
  isOpen: boolean
  isSaving: boolean
  pick: (itemId: number) => void
  problem: SaveProblem | null
  readAgain: () => void
  save: (decision: CompanionDecision) => Promise<SaveOutcome | null>
  // With the draft over it, 0 for none. Null while unknown
  selectedId: number | null
}

// The companion taken into ARAM and the one the player is about to take, which outlives the section it's picked in
export function useCompanionEditor(
  { gameMode, isArena, isModeClear, session }: UseChampSelectResult,
  { id, isChecking, placeId, summoner }: ChampSelectContextIds,
): CompanionEditor {
  const transport = useSharedLCUTransport()
  // Arena by its queue has none, whatever mode the game says
  const isOffered = supportsCompanions(gameMode ?? '') && !isArena
  const picker = useQuery({
    ...createLcuQueryOptions(companionPickerDescriptor, transport),
    enabled: Boolean(transport) && isOffered,
  })
  const isEnabled = isOffered && hasLoadout(session) && picker.data === true
  const inventory = useQuery({
    ...createLcuQueryOptions(companionInventoryDescriptor, transport),
    enabled: Boolean(transport) && isEnabled,
  })
  const disabled = useQuery({
    ...createLcuQueryOptions(disabledCompanionsDescriptor, transport),
    enabled: Boolean(transport) && isEnabled,
  })
  const followedInventory = useFollowedLcu(companionInventoryDescriptor, isEnabled, placeId)
  const followedDisabled = useFollowedLcu(disabledCompanionsDescriptor, isEnabled, placeId)
  const { forgetProblem, isSaving, problem, save } = useAccountSave(isOffered, placeId)
  const draft = useAccountDraft<number>(id)
  const savedId = !isChecking && inventory.data ? readSelectedCompanionId(inventory.data) : null
  const selectedId = savedId === null ? null : (draft.value ?? savedId)
  const isOpen = canChangeLoadout(session)
  const target = readSaveTarget(session, summoner, gameMode)
  const reads = [inventory, disabled]

  return {
    decide: () => {
      return target &&
        savedId !== null &&
        selectedId !== null &&
        selectedId !== savedId &&
        disabled.isSuccess &&
        isOpen &&
        isModeClear &&
        !isSaving
        ? { from: savedId, target, to: selectedId }
        : null
    },
    disabledIds: disabled.data ? new Set(disabled.data[session?.queueId ?? 0]) : null,
    discard: () => {
      draft.clear()
      forgetProblem()
    },
    hasError: reads.some(({ isError }) => {
      return isError
    }),
    inventory: isChecking ? null : (inventory.data ?? null),
    isChanged: selectedId !== savedId,
    isEnabled,
    isKnown: target !== null,
    isLoading:
      isChecking ||
      reads.some(({ isFetching }) => {
        return isFetching
      }),
    isModeClear,
    isOpen,
    isSaving,
    pick: (itemId) => {
      draft.edit(() => {
        return itemId
      })

      forgetProblem()
    },
    // It's about the one picked
    problem: selectedId === savedId ? null : problem,
    readAgain: () => {
      for (const read of reads) {
        if (read.isError) {
          void read.refetch()
        }
      }
    },
    save: async (decision) => {
      if (!followedDisabled || !followedInventory) {
        return null
      }

      const outcome = await save((tools) => {
        return saveCompanion(decision, { disabled: followedDisabled, inventory: followedInventory }, tools)
      })

      if (outcome === 'saved' && draft.value !== null) {
        draft.clear(draft.value)
      }

      return outcome
    },
    selectedId,
  }
}
