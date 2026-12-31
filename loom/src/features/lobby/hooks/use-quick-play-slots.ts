import { type Accessor, createEffect, createMemo, untrack } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { useIsMutating, useMutationState, useQueryClient } from '@tanstack/solid-query'
import { string } from 'valibot'

import { localizeSummonerSpells, useLocalizedSummonerSpells } from '@/core/http/cdragon'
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
import { useMutation, useQuery } from '@/core/query'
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
import { readQueryData } from './use-lobby-support'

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

interface SlotsBase {
  championId: number | undefined
  draft: number
  knownId: number | undefined
  party: string
  slotsKey: string
}

export type QuickPlaySlots = ReturnType<typeof useQuickPlaySlots>

// The local player's two Swift Play options and their changes; every change PUTs both, as the client does
export function useQuickPlaySlots(
  pick: Accessor<{ option: number; part: QuickPlayPart }> | { option: number; part: QuickPlayPart },
) {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const readPick = () => {
    return typeof pick === 'function' ? pick() : pick
  }

  const lobbyQuery = useQuery(() => {
    return createLcuQueryOptions(lobbySessionDescriptor, transport())
  })
  const spellsQuery = useQuery(() => {
    return createLcuQueryOptions(summonerSpellsDescriptor, transport())
  })
  const localizedSpellsQuery = useLocalizedSummonerSpells()
  const putSlots = useSetQuickplayPlayerSlots()
  const lobby = createMemo(() => {
    return readQueryData(lobbyQuery) ?? null
  })
  const slotsKey = createMemo(() => {
    return readSlotsKey(lobby())
  })
  const selector = useLobbySelector(() => {
    return { ...readPick(), selector: 'isQuickPlay' as const }
  })
  const savePage = useSavePerkPage()
  // It starts at the tap, before the mutation, so nothing the client says in between is missed
  const setSlots = useMutation<void, Error, Promise<void>>(() => {
    return {
      mutationFn: (sending: Promise<void>) => {
        return sending
      },
      mutationKey: SAVES_KEY,
      networkMode: 'always',
    }
  })

  let leaving: AbortController | undefined

  const slots = createMemo(() => {
    return readLocalSlots(lobby())
  })
  // One left on its way counts too, as another save would cross it
  const mutatingCount = useIsMutating(() => {
    return { mutationKey: SAVES_KEY }
  })
  const isPending = createMemo(() => {
    return mutatingCount() > 0
  })
  const slotWriteStates = useMutationState(() => {
    return {
      filters: { mutationKey: quickPlaySlotWritesKey },
      select: ({ mutationId, state }) => {
        return { id: mutationId, slots: state.variables }
      },
    }
  })
  const lastSent = createMemo(() => {
    return slotWriteStates().at(-1)
  })

  const base = createMemo<SlotsBase>((previous) => {
    const currentLobby = lobby()
    const currentSlots = slots()
    const currentKey = slotsKey()
    const over = {
      championId: currentSlots[readPick().option]?.championId,
      party: JSON.stringify([currentLobby?.partyId, currentLobby?.localSummonerId, currentLobby?.queueId]),
      slotsKey: currentKey,
    }

    if (!previous) {
      return {
        ...over,
        draft: 0,
        knownId: isPending() ? undefined : lastSent()?.id,
      }
    }

    if (currentKey === previous.slotsKey) {
      return previous
    }

    const sent = lastSent()
    // The very options a save of the player's sent: what's picked meanwhile goes on them, save for another champion, unless
    // It's this screen that sent it
    const isOwnChange =
      sent !== undefined &&
      sent.id !== previous.knownId &&
      JSON.stringify(sent.slots) === JSON.stringify(currentSlots) &&
      over.party === previous.party &&
      (over.championId === previous.championId || !putSlots.isIdle)

    return {
      ...over,
      draft: isOwnChange ? previous.draft : previous.draft + 1,
      knownId: isOwnChange ? sent.id : previous.knownId,
    }
  })

  // Memoize the numeric draft so own-save updates to `base` never invalidate downstream drafts when `draft` is unchanged
  const draft = createMemo(() => {
    return base().draft
  })

  const spells = createMemo(() => {
    return localizeSummonerSpells(filterQuickPlaySpells(readQueryData(spellsQuery) ?? []), readQueryData(localizedSpellsQuery))
  })

  useLcuObserverSync(lobbySessionDescriptor, transport)

  // What has left stays sent; nothing else follows it, nor does its end touch what the player does next
  function leave() {
    leaving?.abort()
    setSlots.reset()
  }

  createEffect(
    () => {
      const currentPick = readPick()

      return `${currentPick.option}:${currentPick.part}`
    },
    () => {
      return () => {
        leave()
      }
    },
  )

  async function send(
    readNext: () => Promise<QuickPlaySlot[]> | QuickPlaySlot[],
    { edited, page }: SlotsSave,
    signal: AbortSignal,
  ): Promise<void> {
    const currentTransport = transport()
    const currentLobby = lobby()
    const pages = page && watchLcu(perksPagesDescriptor, currentTransport)
    let sent: PerkPage | undefined

    function assertSamePage() {
      if (page && pages && isPerkPageChanged(pages.said, page, sent)) {
        throw new PerkPageChangedError()
      }
    }

    try {
      await selector.save({
        asked: currentLobby,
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
              await savePage.mutate(sent)
              signal.throwIfAborted()
              edited.onPageSaved(sent)
            })
          }

          await pages?.refresh()
          signal.throwIfAborted()

          await writeAllowed(() => {
            assertSamePage()

            return putSlots.mutate(next)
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

    leaving = attempt

    void setSlots.mutate(send(readNext, change, attempt.signal)).then(
      () => {
        if (!attempt.signal.aborted) {
          onSaved()
        }
      },
      (error: unknown) => {
        if (!attempt.signal.aborted) {
          onFailed?.(error instanceof Error ? error : new Error(String(error)))
        }
      },
    )
  }

  // The client's last rune page for a champion and position, which it starts a new pick on
  async function readLastPerks(championId: number, position: string): Promise<string | null> {
    const result = await transport()
      ?.request(LcuPaths.perks.quickPlaySelection(championId, position))
      .catch(() => {
        return null
      })

    return result && result.status >= 200 && result.status < 300 ? parseOrNull(string(), result.content) : null
  }

  function setChampion(option: number, { championId, skinId }: { championId: number; skinId: number }, onSaved: () => void) {
    const currentSlots = untrack(slots)

    save(
      async () => {
        const isNewChampion = currentSlots[option]?.championId !== championId
        const { slots: next, swapped } = setSlotChampion(currentSlots, option, championId)
        const slot = next[option]

        if (isNewChampion && !swapped && slot) {
          slot.perks = (await readLastPerks(championId, slot.positionPreference)) ?? currentSlots[option]?.perks ?? ''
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
    get draft() {
      return draft()
    },
    get error() {
      return setSlots.error
    },
    get isOffered() {
      return selector.isOffered
    },
    get isPending() {
      return isPending()
    },
    // To call as the sheet that saves is closed by the player
    leave,
    get queueId() {
      return lobby()?.queueId ?? null
    },
    get scarcePositions() {
      return lobby()?.scarcePositions ?? []
    },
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
      const currentSlots = untrack(slots)
      let isPageSaved = false

      save(
        () => {
          return updateSlot(currentSlots, option, { perks: toSlotPerks(runes) })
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
      const currentSlots = untrack(slots)

      save(
        () => {
          return updateSlot(currentSlots, option, { perks: toSlotPerks(page) })
        },
        { onSaved, page },
      )
    },
    setPosition: (option: number, position: string, onSaved: () => void) => {
      const currentSlots = untrack(slots)
      const currentSpells = untrack(spells)

      save(
        () => {
          return setSlotPosition(
            currentSlots,
            { option, position },
            currentSpells.map(({ id }) => {
              return id
            }),
          )
        },
        { onSaved },
      )
    },
    // The client's rune recommender sets the spells it suggests along with the page
    setRecommendedPage: (option: number, page: RecommendedPage, onSaved: () => void) => {
      const currentSlots = untrack(slots)
      const [spell1, spell2] = page.spellIds
      const suggestedSpells = spell1 && spell2 ? { spell1, spell2 } : {}
      const perks = toSlotPerks({ ...page, selectedPerkIds: page.perkIds })

      save(
        () => {
          return updateSlot(currentSlots, option, { perks, ...suggestedSpells })
        },
        { onSaved },
      )
    },
    setSpells: (option: number, [spell1, spell2]: readonly [number, number], onSaved: () => void) => {
      const currentSlots = untrack(slots)

      save(
        () => {
          return updateSlot(currentSlots, option, { spell1, spell2 })
        },
        { onSaved },
      )
    },
    get slots() {
      return slots()
    },
    get spells() {
      return spells()
    },
    get summonerId() {
      return lobby()?.localSummonerId ?? null
    },
  }
}
