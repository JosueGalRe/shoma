import { useEffect, useState } from 'react'

import { hashKey, useQueryClient } from '@tanstack/react-query'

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
export function useChampSelectContext({
  gameMode,
  isAram,
  isArena,
  session,
}: Pick<UseChampSelectResult, 'gameMode' | 'isAram' | 'isArena' | 'session'>): ChampSelectContextIds {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const account = useAccountStore((state) => {
    return state.puuid
  })
  const needsSummoner = isAram || isArena || supportsCompanions(gameMode ?? '')
  const summoner = useLocalSummoner(session, needsSummoner)
  const puuid = readPuuid(summoner)
  const [hadOwner, setHadOwner] = useState(false)
  const isIdentified = puuid === account && isLocalPlayer(session, summoner)
  const [reconnections, setReconnections] = useState(0)
  const [waitingForSession, setWaitingForSession] = useState(false)
  const isChecking = (hadOwner || (needsSummoner && reconnections > 0)) && (!isIdentified || waitingForSession)
  const [tracked, setTracked] = useState<{ context: ChampSelectContext | null; id: number; placeId: number }>({
    context: null,
    id: 0,
    placeId: 0,
  })
  const now = session && findLocalMember(session) ? { puuid, reconnections, session } : null

  // A first preview can wait for its owner. After that, never show the last owner's data while identifying the next.
  if (isIdentified && !hadOwner) {
    setHadOwner(true)
  }

  // The account can answer before the cached session even starts refetching. Wait for a new read or update.
  useEffect(() => {
    const stopReconnect = transport?.onReconnect(() => {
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
  }, [queryClient, transport])

  if (tracked.context && now && isSameContext(tracked.context, now)) {
    const context = learnContext(tracked.context, now)

    if (context !== tracked.context) {
      setTracked({ ...tracked, context })
    }
  } else if (tracked.context || now) {
    const isLike = tracked.context && now && isLikeContext(tracked.context, now)

    setTracked({ context: now, id: tracked.id + 1, placeId: isLike ? tracked.placeId : tracked.placeId + 1 })
  }

  return { ...tracked, isChecking, summoner: isChecking ? null : summoner }
}

// Something open over the screen, which closes in another context
export function useOpenIn(contextId: number): [boolean, (open: boolean) => void] {
  const [openedIn, setOpenedIn] = useState<number | null>(null)

  if (openedIn !== null && openedIn !== contextId) {
    setOpenedIn(null)
  }

  return [
    openedIn === contextId,
    (open) => {
      setOpenedIn(open ? contextId : null)
    },
  ]
}
