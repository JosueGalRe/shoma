import { createMemo } from 'solid-js'

import { useQuery } from '@tanstack/solid-query'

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
import { readQueryData } from '../query-utils'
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
export function useEmoteEditor(champSelect: UseChampSelectResult, context: ChampSelectContextIds): EmoteEditor {
  const transport = useSharedLCUTransport()
  const isOffered = createMemo(() => {
    return champSelect.isAram || champSelect.isArena
  })
  const button = useQuery(() => {
    const currentTransport = transport()

    return {
      ...createLcuQueryOptions(emoteButtonDescriptor, currentTransport),
      enabled: Boolean(currentTransport) && isOffered(),
    }
  })
  const panel = useQuery(() => {
    const currentTransport = transport()

    return {
      ...createLcuQueryOptions(emotePanelDescriptor, currentTransport),
      enabled: Boolean(currentTransport) && isOffered(),
    }
  })
  const loadout = useQuery(() => {
    return createLcuQueryOptions(accountLoadoutDescriptor, transport())
  })
  const followedLoadout = useFollowedLcu(emoteLoadoutDescriptor, isOffered, () => {
    return context.placeId
  })
  const followedCatalog = useFollowedLcu(emoteCatalogDescriptor, isOffered, () => {
    return context.placeId
  })
  const accountSave = useAccountSave(isOffered, () => {
    return context.placeId
  })
  const draft = useAccountDraft<Partial<EmoteLoadout>>(() => {
    return context.id
  })
  const saved = createMemo(() => {
    return context.isChecking ? null : (readQueryData(loadout)?.emotes ?? null)
  })
  const changes = createMemo(() => {
    const currentSaved = saved()

    return currentSaved ? readEmoteChanges(draft.value ?? {}, currentSaved) : []
  })
  const isOpen = createMemo(() => {
    return canChangeEmotes(champSelect.session)
  })
  const target = createMemo(() => {
    return readSaveTarget(champSelect.session, context.summoner, champSelect.gameMode)
  })
  const emotes = createMemo<EmoteLoadout | null>(() => {
    const currentSaved = saved()

    return currentSaved ? { ...currentSaved, ...draft.value } : null
  })
  const isEnabled = createMemo(() => {
    return isOffered() && hasLoadout(champSelect.session) && readQueryData(button) === true && readQueryData(panel) === true
  })

  return {
    decide: () => {
      const currentTarget = target()
      const currentLoadout = readQueryData(loadout)
      const currentChanges = changes()

      return currentTarget &&
        currentLoadout &&
        currentChanges.length > 0 &&
        isOpen() &&
        champSelect.isModeClear &&
        !accountSave.isSaving
        ? { changes: currentChanges, loadoutId: currentLoadout.id, target: currentTarget }
        : null
    },
    discard: () => {
      draft.clear()
      accountSave.forgetProblem()
    },
    get emotes() {
      return emotes()
    },
    get isChanged() {
      return changes().length > 0
    },
    get isEnabled() {
      return isEnabled()
    },
    get isKnown() {
      return target() !== null
    },
    get isLoading() {
      return context.isChecking || loadout.isFetching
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
    pick: (slot, itemId) => {
      draft.edit((current) => {
        return { ...current, [slot]: itemId ?? EMPTY_EMOTE_ID }
      })

      accountSave.forgetProblem()
    },
    // It's about what's picked
    get problem() {
      return changes().length > 0 ? accountSave.problem : null
    },
    readAgain: () => {
      void loadout.refetch()
    },
    save: async (decision) => {
      const currentCatalog = followedCatalog()
      const currentLoadout = followedLoadout()

      if (!currentCatalog || !currentLoadout) {
        return null
      }

      const outcome = await accountSave.save((tools) => {
        return saveEmotes(decision, { catalog: currentCatalog, loadout: currentLoadout }, tools)
      })

      if (outcome === 'saved' && draft.value) {
        draft.clear(draft.value)
      }

      return outcome
    },
    get saved() {
      return saved()
    },
  }
}
