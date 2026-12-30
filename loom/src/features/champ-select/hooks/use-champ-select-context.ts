import { type Accessor, createEffect, createMemo, createSignal } from 'solid-js'

import { hashKey, useQueryClient } from '@tanstack/solid-query'

import { champSelectSessionDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useAccountStore } from '@/core/state/account-store'

import { findLocalMember, supportsCompanions } from '../loadout-access'
import { type ChampSelectContext, isLikeContext, isLocalPlayer, isSameContext, learnContext, readPuuid } from '../save-context'

import { useLocalSummoner } from './use-local-summoner'

import type { UseChampSelectResult } from './use-champ-select'

const SESSION_QUERY_HASH = hashKey(champSelectSessionDescriptor.queryKey)

export interface ChampSelectContextIds {
  // Of what's picked or open
  id: number
  // Of what the client told: only what's known to be of another isn't of use
  placeId: number
  isChecking: boolean
  summoner: Record<string, unknown> | null
}

// Another number for each account and champ select the player is in, for what's picked or open in one not to go on in the
// Next: the screen stays through a lost connection, which may come back to any other
export function useChampSelectContext(
  game: Pick<UseChampSelectResult, 'gameMode' | 'isAram' | 'isArena' | 'session'>,
): ChampSelectContextIds {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const account = useAccountStore()
  const needsSummoner = createMemo(() => {
    return game.isAram || game.isArena || supportsCompanions(game.gameMode ?? '')
  })
  const summoner = useLocalSummoner(() => {
    return game.session
  }, needsSummoner)
  const puuid = createMemo(() => {
    return readPuuid(summoner())
  })
  const isIdentified = createMemo(() => {
    return puuid() === account.puuid && isLocalPlayer(game.session, summoner())
  })
  // A first preview can wait for its owner. After that, never show the last owner's data while identifying the next.
  const hadOwner = createMemo<boolean>((prev) => {
    return Boolean(prev) || isIdentified()
  })
  const [reconnections, setReconnections] = createSignal(0)
  const [waitingForSession, setWaitingForSession] = createSignal(false)
  const isChecking = createMemo(() => {
    return (hadOwner() || (needsSummoner() && reconnections() > 0)) && (!isIdentified() || waitingForSession())
  })
  const now = createMemo<ChampSelectContext | null>(() => {
    const currentSession = game.session

    if (!currentSession || !findLocalMember(currentSession)) {
      return null
    }

    // Snapshot key identity fields explicitly so context changes always register
    return {
      puuid: puuid(),
      reconnections: reconnections(),
      session: { ...currentSession },
    }
  })

  // The account can answer before the cached session even starts refetching. Wait for a new read or update.
  createEffect(transport, (currentTransport) => {
    const stopReconnect = currentTransport?.onReconnect(() => {
      setWaitingForSession(true)

      setReconnections((count) => {
        return count + 1
      })
    })
    const stopSession = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'success' && event.query.queryHash === SESSION_QUERY_HASH) {
        setWaitingForSession(false)
      }
    })

    return () => {
      stopReconnect?.()
      stopSession()
    }
  })

  const tracked = createMemo<{ context: ChampSelectContext | null; id: number; placeId: number }>((prev) => {
    const current = prev ?? { context: null, id: 0, placeId: 0 }
    const next = now()

    if (current.context && next && isSameContext(current.context, next)) {
      const learned = learnContext(current.context, next)

      return learned === current.context ? current : { ...current, context: learned }
    }

    if (current.context || next) {
      const isLike = Boolean(current.context && next && isLikeContext(current.context, next))

      return { context: next, id: current.id + 1, placeId: isLike ? current.placeId : current.placeId + 1 }
    }

    return current
  })

  return {
    get id() {
      return tracked().id
    },
    get isChecking() {
      return isChecking()
    },
    get placeId() {
      return tracked().placeId
    },
    get summoner() {
      return isChecking() ? null : summoner()
    },
  }
}

// Something open over the screen, which closes in another context
export function useOpenIn(contextId: Accessor<number> | number): [Accessor<boolean>, (open: boolean) => void] {
  const readContextId = () => {
    return typeof contextId === 'function' ? contextId() : contextId
  }

  const [openedIn, setOpenedIn] = createSignal<number | null>((prev) => {
    const currentContextId = readContextId()

    return prev !== null && prev === currentContextId ? prev : null
  })

  const isOpen = createMemo(() => {
    return openedIn() === readContextId()
  })

  return [
    isOpen,
    (open) => {
      setOpenedIn(open ? readContextId() : null)
    },
  ]
}
