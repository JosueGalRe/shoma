import { createMemo } from 'solid-js'

import { useQuery } from '@tanstack/solid-query'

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
import { readQueryData } from '../query-utils'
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
export function useCompanionEditor(champSelect: UseChampSelectResult, context: ChampSelectContextIds): CompanionEditor {
  const transport = useSharedLCUTransport()
  // Arena by its queue has none, whatever mode the game says
  const isOffered = createMemo(() => {
    return supportsCompanions(champSelect.gameMode ?? '') && !champSelect.isArena
  })
  const picker = useQuery(() => {
    const currentTransport = transport()

    return {
      ...createLcuQueryOptions(companionPickerDescriptor, currentTransport),
      enabled: Boolean(currentTransport) && isOffered(),
    }
  })
  const isEnabled = createMemo(() => {
    return isOffered() && hasLoadout(champSelect.session) && readQueryData(picker) === true
  })
  const inventory = useQuery(() => {
    const currentTransport = transport()

    return {
      ...createLcuQueryOptions(companionInventoryDescriptor, currentTransport),
      enabled: Boolean(currentTransport) && isEnabled(),
    }
  })
  const disabled = useQuery(() => {
    const currentTransport = transport()

    return {
      ...createLcuQueryOptions(disabledCompanionsDescriptor, currentTransport),
      enabled: Boolean(currentTransport) && isEnabled(),
    }
  })
  const followedInventory = useFollowedLcu(companionInventoryDescriptor, isEnabled, () => {
    return context.placeId
  })
  const followedDisabled = useFollowedLcu(disabledCompanionsDescriptor, isEnabled, () => {
    return context.placeId
  })
  const accountSave = useAccountSave(isOffered, () => {
    return context.placeId
  })
  const draft = useAccountDraft<number>(() => {
    return context.id
  })
  const savedId = createMemo(() => {
    const currentInventory = readQueryData(inventory)

    return !context.isChecking && currentInventory ? readSelectedCompanionId(currentInventory) : null
  })
  const selectedId = createMemo(() => {
    const currentSaved = savedId()

    return currentSaved === null ? null : (draft.value ?? currentSaved)
  })
  const isOpen = createMemo(() => {
    return canChangeLoadout(champSelect.session)
  })
  const target = createMemo(() => {
    return readSaveTarget(champSelect.session, context.summoner, champSelect.gameMode)
  })
  const disabledIds = createMemo<ReadonlySet<string> | null>(() => {
    const currentDisabled = readQueryData(disabled)

    return currentDisabled ? new Set(currentDisabled[champSelect.session?.queueId ?? 0]) : null
  })
  const reads = [inventory, disabled]

  return {
    decide: () => {
      const currentTarget = target()
      const currentSaved = savedId()
      const currentSelected = selectedId()

      return currentTarget &&
        currentSaved !== null &&
        currentSelected !== null &&
        currentSelected !== currentSaved &&
        disabled.isSuccess &&
        isOpen() &&
        champSelect.isModeClear &&
        !accountSave.isSaving
        ? { from: currentSaved, target: currentTarget, to: currentSelected }
        : null
    },
    get disabledIds() {
      return disabledIds()
    },
    discard: () => {
      draft.clear()
      accountSave.forgetProblem()
    },
    get hasError() {
      return reads.some((read) => {
        return read.isError
      })
    },
    get inventory() {
      return context.isChecking ? null : (readQueryData(inventory) ?? null)
    },
    get isChanged() {
      return selectedId() !== savedId()
    },
    get isEnabled() {
      return isEnabled()
    },
    get isKnown() {
      return target() !== null
    },
    get isLoading() {
      return (
        context.isChecking ||
        reads.some((read) => {
          return read.isFetching
        })
      )
    },
    get isModeClear() {
      return champSelect.isModeClear
    },
    get isOpen() {
      return isOpen()
    },
    get isSaving() {
      return accountSave.isSaving
    },
    pick: (itemId) => {
      draft.edit(() => {
        return itemId
      })

      accountSave.forgetProblem()
    },
    // It's about the one picked
    get problem() {
      return selectedId() === savedId() ? null : accountSave.problem
    },
    readAgain: () => {
      for (const read of reads) {
        if (read.isError) {
          void read.refetch()
        }
      }
    },
    save: async (decision) => {
      const currentDisabled = followedDisabled()
      const currentInventory = followedInventory()

      if (!currentDisabled || !currentInventory) {
        return null
      }

      const outcome = await accountSave.save((tools) => {
        return saveCompanion(decision, { disabled: currentDisabled, inventory: currentInventory }, tools)
      })

      if (outcome === 'saved' && draft.value !== null) {
        draft.clear(draft.value)
      }

      return outcome
    },
    get selectedId() {
      return selectedId()
    },
  }
}
