import { useQuery } from '@tanstack/react-query'

import { type EmoteLoadout, type EmoteSlot, EMPTY_EMOTE_ID } from '@/core/lcu/parsers/cosmetics'
import {
  accountLoadoutDescriptor,
  createLcuQueryOptions,
  emoteButtonDescriptor,
  emoteCatalogDescriptor,
  emotePanelDescriptor,
} from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { type EmoteDecision, emoteLoadoutDescriptor, saveEmotes, type SaveOutcome, type SaveProblem } from '../account-save'
import { readEmoteChanges } from '../cosmetic-utils'
import { canChangeEmotes, hasLoadout } from '../loadout-access'
import { readSaveTarget } from '../save-context'

import { useAccountDraft } from './use-account-draft'
import { useAccountSave } from './use-account-save'
import { useFollowedLcu } from './use-followed-lcu'

import type { UseChampSelectResult } from './use-champ-select'
import type { ChampSelectContextIds } from './use-champ-select-context'

export interface EmoteEditor {
  // Null while there's nothing to save, or it can't be
  decide: () => EmoteDecision | null
  discard: () => void
  // With the draft over it. Null while unknown, or when it didn't come whole
  emotes: EmoteLoadout | null
  isChanged: boolean
  // Whether the client has emotes in this champ select, and for this player
  isEnabled: boolean
  // Whether the client said whose account it is and that it's the one in the game, without which nothing is saved
  isKnown: boolean
  isLoading: boolean
  // Whether nothing says it's of another mode
  isModeClear: boolean
  isOpen: boolean
  isSaving: boolean
  pick: (slot: EmoteSlot, itemId: number | null) => void
  problem: SaveProblem | null
  readAgain: () => void
  // As the client has them
  saved: EmoteLoadout | null
  save: (decision: EmoteDecision) => Promise<SaveOutcome | null>
}

// The account's emotes and what the player is about to change of them, which outlives the section it's picked in
export function useEmoteEditor(
  { gameMode, isAram, isArena, isModeClear, session }: UseChampSelectResult,
  { id, isChecking, placeId, summoner }: ChampSelectContextIds,
): EmoteEditor {
  const transport = useSharedLCUTransport()
  const isOffered = isAram || isArena
  const button = useQuery({
    ...createLcuQueryOptions(emoteButtonDescriptor, transport),
    enabled: Boolean(transport) && isOffered,
  })
  const panel = useQuery({
    ...createLcuQueryOptions(emotePanelDescriptor, transport),
    enabled: Boolean(transport) && isOffered,
  })
  const loadout = useQuery(createLcuQueryOptions(accountLoadoutDescriptor, transport))
  const followedLoadout = useFollowedLcu(emoteLoadoutDescriptor, isOffered, placeId)
  const followedCatalog = useFollowedLcu(emoteCatalogDescriptor, isOffered, placeId)
  const { forgetProblem, isSaving, problem, save } = useAccountSave(isOffered, placeId)
  const draft = useAccountDraft<Partial<EmoteLoadout>>(id)
  const saved = isChecking ? null : (loadout.data?.emotes ?? null)
  const changes = saved ? readEmoteChanges(draft.value ?? {}, saved) : []
  const isOpen = canChangeEmotes(session)
  const target = readSaveTarget(session, summoner, gameMode)

  return {
    decide: () => {
      return target && loadout.data && changes.length > 0 && isOpen && isModeClear && !isSaving
        ? { changes, loadoutId: loadout.data.id, target }
        : null
    },
    discard: () => {
      draft.clear()
      forgetProblem()
    },
    emotes: saved ? { ...saved, ...draft.value } : null,
    isChanged: changes.length > 0,
    isEnabled: isOffered && hasLoadout(session) && button.data === true && panel.data === true,
    isKnown: target !== null,
    isLoading: isChecking || loadout.isFetching,
    isModeClear,
    isOpen,
    isSaving,
    pick: (slot, itemId) => {
      draft.edit((current) => {
        return { ...current, [slot]: itemId ?? EMPTY_EMOTE_ID }
      })

      forgetProblem()
    },
    // It's about what's picked
    problem: changes.length > 0 ? problem : null,
    readAgain: () => {
      void loadout.refetch()
    },
    save: async (decision) => {
      if (!followedCatalog || !followedLoadout) {
        return null
      }

      const outcome = await save((tools) => {
        return saveEmotes(decision, { catalog: followedCatalog, loadout: followedLoadout }, tools)
      })

      if (outcome === 'saved' && draft.value) {
        draft.clear(draft.value)
      }

      return outcome
    },
    saved,
  }
}
