import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { LcuPaths } from '@shoma/protocol-contract'
import { useIsMutating, useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { string } from 'valibot'

import { quickPlaySlotWritesKey, useSavePerkPage, useSetQuickplayPlayerSlots } from '@/core/lcu/lcu-mutations'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { parseOrNull } from '@/core/lcu/parsers/base'
import {
  createLcuQueryOptions,
  lobbySessionDescriptor,
  perksPagesDescriptor,
  summonerSpellsDescriptor,
  watchLcu,
} from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import {
  copySlots,
  filterQuickPlaySpells,
  isPerkPageChanged,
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

// The picked page isn't the one the player saw any more: only another pick will do
export class PerkPageChangedError extends Error {
  override name = 'PerkPageChangedError'
}

// Its saves, whichever of its screens sent them
const SAVES_KEY = ['quick-play-saves']

type PageRunes = Pick<PerkPage, 'primaryStyleId' | 'selectedPerkIds' | 'subStyleId'>

interface SlotsSave {
  // To write on the page first
  edited?: { onPageSaved: (page: PerkPage) => void; runes: PageRunes }
  // The rune page the player picked or edited, as they saw it
  page?: PerkPage
}

export type QuickPlaySlots = ReturnType<typeof useQuickPlaySlots>

// The local player's two Swift Play options and their changes; every change PUTs both, as the client does
export function useQuickPlaySlots(pick: { option: number; part: QuickPlayPart }) {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const lobbyQuery = useQuery(createLcuQueryOptions(lobbySessionDescriptor, transport))
  const spellsQuery = useQuery(createLcuQueryOptions(summonerSpellsDescriptor, transport))
  const putSlots = useSetQuickplayPlayerSlots()
  const lobby = lobbyQuery.data ?? null
  const slotsKey = readSlotsKey(lobby)
  const selector = useLobbySelector({ ...pick, selector: 'isQuickPlay' })
  const savePage = useSavePerkPage()
  // It starts at the tap, before the mutation, so nothing the client says in between is missed
  const setSlots = useMutation({
    mutationFn: (sending: Promise<void>) => {
      return sending
    },
    mutationKey: SAVES_KEY,
    networkMode: 'always',
  })
  const leaving = useRef<AbortController>(undefined)
  const slots = readLocalSlots(lobby)
  // One left on its way counts too, as another save would cross it
  const isPending = useIsMutating({ mutationKey: SAVES_KEY }) > 0
  const lastSent = useMutationState({
    filters: { mutationKey: quickPlaySlotWritesKey },
    select: ({ mutationId, state }) => {
      return { id: mutationId, slots: state.variables }
    },
  }).at(-1)
  const over = {
    championId: slots[pick.option]?.championId,
    party: JSON.stringify([lobby?.partyId, lobby?.localSummonerId, lobby?.queueId]),
    slotsKey,
  }
  const [base, setBase] = useState({ ...over, draft: 0, knownId: isPending ? undefined : lastSent?.id })

  if (slotsKey !== base.slotsKey) {
    // The very options a save of the player's sent: what's picked meanwhile goes on them, save for another champion, unless
    // It's this screen that sent it
    const isOwnChange =
      lastSent !== undefined &&
      lastSent.id !== base.knownId &&
      JSON.stringify(lastSent.slots) === JSON.stringify(slots) &&
      over.party === base.party &&
      (over.championId === base.championId || !putSlots.isIdle)

    setBase({
      ...over,
      draft: isOwnChange ? base.draft : base.draft + 1,
      knownId: isOwnChange ? lastSent.id : base.knownId,
    })
  }

  const spells = filterQuickPlaySpells(spellsQuery.data ?? [])

  useLcuObserverSync(lobbySessionDescriptor, transport)

  // What has left stays sent; nothing else follows it, nor does its end touch what the player does next
  function leave() {
    leaving.current?.abort()
    setSlots.reset()
  }

  const leaveScreen = useEffectEvent(leave)

  useEffect(() => {
    return () => {
      leaveScreen()
    }
    // eslint-disable-next-line react/exhaustive-effect-dependencies -- Another picker is another screen, in the same route
  }, [pick.option, pick.part])

  async function send(
    readNext: () => Promise<QuickPlaySlot[]> | QuickPlaySlot[],
    { edited, page }: SlotsSave,
    signal: AbortSignal,
  ): Promise<void> {
    const pages = page && watchLcu(perksPagesDescriptor, transport)
    let sent: PerkPage | undefined

    function assertSamePage() {
      if (page && pages && isPerkPageChanged(pages.said, page, sent)) {
        throw new PerkPageChangedError()
      }
    }

    try {
      await selector.save({
        asked: lobby,
        readKey: readSlotsKey,
        send: async (writeAllowed) => {
          const next = await readNext()

          signal.throwIfAborted()

          if (page && pages && edited) {
            await pages.refresh()
            signal.throwIfAborted()

            await writeAllowed(async () => {
              assertSamePage()

              const versions = pages.said.flatMap((current) => {
                return (
                  current?.find(({ id }) => {
                    return id === page.id
                  }) ?? []
                )
              })

              if (
                !versions.every(({ isEditable }) => {
                  return isEditable
                })
              ) {
                throw new PerkPageChangedError()
              }

              const [now] = versions

              // Its name or another detail changing right now: which is the newer one can't be told, so none is taken back
              if (
                versions.some((version) => {
                  return JSON.stringify(version) !== JSON.stringify(now)
                })
              ) {
                throw new Error('The rune page is changing')
              }

              sent = { ...page, ...now, ...edited.runes }
              await savePage.mutateAsync(sent)
              signal.throwIfAborted()
              edited.onPageSaved(sent)
            })
          }

          await pages?.refresh()
          signal.throwIfAborted()

          await writeAllowed(() => {
            assertSamePage()

            return putSlots.mutateAsync(next)
          })
        },
        signal,
      })
    } catch (error) {
      // Until the screen has the new pages, the old one would seem to be there to pick again
      if (error instanceof PerkPageChangedError) {
        await queryClient.invalidateQueries({ queryKey: perksPagesDescriptor.queryKey })
      } else if (sent) {
        // Saved, but maybe not told since: once it is, it's there to put on the option
        void queryClient.invalidateQueries({ queryKey: perksPagesDescriptor.queryKey })
      }

      throw error
    } finally {
      pages?.stop()
    }
  }

  function save(
    readNext: () => Promise<QuickPlaySlot[]> | QuickPlaySlot[],
    { onFailed, onSaved, ...change }: SlotsSave & { onFailed?: (error: Error) => void; onSaved: () => void },
  ) {
    // Two taps may come before the button is disabled
    if (queryClient.isMutating({ mutationKey: SAVES_KEY }) > 0) {
      return
    }

    const attempt = new AbortController()

    leaving.current = attempt

    setSlots.mutate(send(readNext, change, attempt.signal), {
      onError: onFailed,
      onSuccess: onSaved,
    })
  }

  // The client's last rune page for a champion and position, which it starts a new pick on
  async function readLastPerks(championId: number, position: string): Promise<string | null> {
    const result = await transport?.request(LcuPaths.perks.quickPlaySelection(championId, position)).catch(() => {
      return null
    })

    return result && result.status >= 200 && result.status < 300 ? parseOrNull(string(), result.content) : null
  }

  function setChampion(option: number, { championId, skinId }: { championId: number; skinId: number }, onSaved: () => void) {
    save(
      async () => {
        const isNewChampion = slots[option]?.championId !== championId
        const { slots: next, swapped } = setSlotChampion(slots, option, championId)
        const slot = next[option]

        if (isNewChampion && !swapped && slot) {
          slot.perks = (await readLastPerks(championId, slot.positionPreference)) ?? slots[option]?.perks ?? ''
        }

        return updateSlot(next, option, { skinId })
      },
      { onSaved },
    )
  }

  return {
    clearError: () => {
      // While one is on its way it would forget it, not its error
      if (!setSlots.isPending) {
        setSlots.reset()
      }
    },
    // Another one once the options change from elsewhere: what was picked on the old ones is for no others
    draft: base.draft,
    error: setSlots.error,
    isOffered: selector.isOffered,
    isPending,
    // To call as the sheet that saves is closed by the player
    leave,
    queueId: lobby?.queueId ?? null,
    scarcePositions: lobby?.scarcePositions ?? [],
    setChampion,
    // Its new runes go on the page, and then on the option
    setEditedPage: (
      option: number,
      page: PerkPage,
      {
        onLost,
        onPageSaved,
        onSaved,
        runes,
      }: { onLost: () => void; onPageSaved: (page: PerkPage) => void; onSaved: () => void; runes: PageRunes },
    ) => {
      let isPageSaved = false

      save(
        () => {
          return updateSlot(slots, option, { perks: toSlotPerks(runes) })
        },
        {
          edited: {
            onPageSaved: (saved) => {
              isPageSaved = true
              onPageSaved(saved)
            },
            runes,
          },
          // Any other failure can be tried again as it is
          onFailed: (error) => {
            if (isPageSaved || error instanceof PerkPageChangedError) {
              onLost()
            }
          },
          onSaved,
          page,
        },
      )
    },
    setPerks: (option: number, page: PerkPage, onSaved: () => void) => {
      save(
        () => {
          return updateSlot(slots, option, { perks: toSlotPerks(page) })
        },
        { onSaved, page },
      )
    },
    setPosition: (option: number, position: string, onSaved: () => void) => {
      save(
        () => {
          return setSlotPosition(
            slots,
            { option, position },
            spells.map(({ id }) => {
              return id
            }),
          )
        },
        { onSaved },
      )
    },
    // The client's rune recommender sets the spells it suggests along with the page
    setRecommendedPage: (option: number, page: RecommendedPage, onSaved: () => void) => {
      const [spell1, spell2] = page.spellIds
      const suggestedSpells = spell1 && spell2 ? { spell1, spell2 } : {}
      const perks = toSlotPerks({ ...page, selectedPerkIds: page.perkIds })

      save(
        () => {
          return updateSlot(slots, option, { perks, ...suggestedSpells })
        },
        { onSaved },
      )
    },
    setSpells: (option: number, [spell1, spell2]: readonly [number, number], onSaved: () => void) => {
      save(
        () => {
          return updateSlot(slots, option, { spell1, spell2 })
        },
        { onSaved },
      )
    },
    slots,
    spells,
    summonerId: lobby?.localSummonerId ?? null,
  }
}
