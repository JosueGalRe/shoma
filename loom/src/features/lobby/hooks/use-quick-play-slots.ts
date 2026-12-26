import { useState } from 'react'

import { LcuPaths } from '@shoma/protocol-contract'
import { useMutation, useQuery } from '@tanstack/react-query'
import { string } from 'valibot'

import { useSetQuickplayPlayerSlots } from '@/core/lcu/lcu-mutations'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { parseOrNull } from '@/core/lcu/parsers/base'
import { createLcuQueryOptions, lobbySessionDescriptor, summonerSpellsDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import {
  copySlots,
  filterQuickPlaySpells,
  type QuickPlayPart,
  setSlotChampion,
  setSlotPosition,
  toSlotPerks,
  updateSlot,
} from '../utils/quick-play-slots'

import { useLobbySelector } from './use-lobby-selector'

import type { QuickPlaySlot } from '@/core/lcu/parsers/lobby'
import type { PerkPage, RecommendedPage } from '@/core/lcu/parsers/perks'
import type { LobbySession } from '@/core/lcu/queries'

function readLocalSlots(lobby: LobbySession | null | undefined): QuickPlaySlot[] {
  const local = lobby?.members.find((member) => {
    return member.isLocalMember
  })

  return copySlots(local?.quickPlaySlots)
}

// Whose lobby, in which queue, with which options: a change was chosen for exactly these
function readSlotsKey(lobby: LobbySession | null | undefined): string {
  return JSON.stringify([lobby?.partyId, lobby?.localSummonerId, lobby?.queueId, readLocalSlots(lobby)])
}

export type QuickPlaySlots = ReturnType<typeof useQuickPlaySlots>

// The local player's two Swift Play options and their changes; every change PUTs both, as the client does
export function useQuickPlaySlots(pick: { option: number; part: QuickPlayPart }) {
  const transport = useSharedLCUTransport()
  const lobbyQuery = useQuery(createLcuQueryOptions(lobbySessionDescriptor, transport))
  const spellsQuery = useQuery(createLcuQueryOptions(summonerSpellsDescriptor, transport))
  const putSlots = useSetQuickplayPlayerSlots()
  const lobby = lobbyQuery.data ?? null
  const slotsKey = readSlotsKey(lobby)
  const selector = useLobbySelector({ ...pick, selector: 'isQuickPlay' })
  const setSlots = useMutation({
    mutationFn: ({ asked, next }: { asked: LobbySession | null; next: QuickPlaySlot[] }) => {
      return selector.save({
        asked,
        readKey: readSlotsKey,
        send: () => {
          return putSlots.mutateAsync(next)
        },
      })
    },
  })
  const [isReadingRunes, setIsReadingRunes] = useState(false)
  const slots = readLocalSlots(lobby)
  const isPending = setSlots.isPending || isReadingRunes
  const savedAt = setSlots.isSuccess ? setSlots.submittedAt : 0
  const [base, setBase] = useState({ draft: 0, savedAt: 0, slotsKey })
  const isOwnChange = savedAt !== 0 && savedAt !== base.savedAt

  // Told apart only once the player's own change is answered: until then the new options may be its
  if (!isPending && (isOwnChange || slotsKey !== base.slotsKey)) {
    setBase({
      draft: isOwnChange ? base.draft : base.draft + 1,
      savedAt: isOwnChange ? savedAt : base.savedAt,
      slotsKey,
    })
  }

  const spells = filterQuickPlaySpells(spellsQuery.data ?? [])

  useLcuObserverSync(lobbySessionDescriptor, transport)

  function save(next: QuickPlaySlot[], onSaved: () => void) {
    setSlots.mutate({ asked: lobby, next }, { onSuccess: onSaved })
  }

  // The client's last rune page for a champion and position, which it starts a new pick on
  async function readLastPerks(championId: number, position: string): Promise<string | null> {
    const result = await transport?.request(LcuPaths.perks.quickPlaySelection(championId, position)).catch(() => {
      return null
    })

    return result && result.status >= 200 && result.status < 300 ? parseOrNull(string(), result.content) : null
  }

  async function setChampion(
    option: number,
    { championId, skinId }: { championId: number; skinId: number },
    onSaved: () => void,
  ) {
    const isNewChampion = slots[option]?.championId !== championId
    const { slots: next, swapped } = setSlotChampion(slots, option, championId)
    const slot = next[option]

    if (isNewChampion && !swapped && slot) {
      setIsReadingRunes(true)
      slot.perks = (await readLastPerks(championId, slot.positionPreference)) ?? slots[option]?.perks ?? ''
      setIsReadingRunes(false)
    }

    save(updateSlot(next, option, { skinId }), onSaved)
  }

  return {
    clearError: setSlots.reset,
    // Another one once the options change from elsewhere: what was picked on the old ones is for no others
    draft: base.draft,
    error: setSlots.error,
    isOffered: selector.isOffered,
    isPending,
    queueId: lobby?.queueId ?? null,
    scarcePositions: lobby?.scarcePositions ?? [],
    setChampion,
    setPerks: (option: number, page: PerkPage, onSaved: () => void) => {
      save(updateSlot(slots, option, { perks: toSlotPerks(page) }), onSaved)
    },
    setPosition: (option: number, position: string, onSaved: () => void) => {
      save(
        setSlotPosition(
          slots,
          { option, position },
          spells.map(({ id }) => {
            return id
          }),
        ),
        onSaved,
      )
    },
    // The client's rune recommender sets the spells it suggests along with the page
    setRecommendedPage: (option: number, page: RecommendedPage, onSaved: () => void) => {
      const [spell1, spell2] = page.spellIds
      const suggestedSpells = spell1 && spell2 ? { spell1, spell2 } : {}
      const perks = toSlotPerks({ ...page, selectedPerkIds: page.perkIds })

      save(updateSlot(slots, option, { perks, ...suggestedSpells }), onSaved)
    },
    setSpells: (option: number, [spell1, spell2]: readonly [number, number], onSaved: () => void) => {
      save(updateSlot(slots, option, { spell1, spell2 }), onSaved)
    },
    slots,
    spells,
    summonerId: lobby?.localSummonerId ?? null,
  }
}
