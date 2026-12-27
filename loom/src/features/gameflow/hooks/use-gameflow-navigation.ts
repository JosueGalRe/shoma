import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from 'react'

import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { champSelectSessionDescriptor, createLcuQueryOptions, gameflowPhaseDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useUiStore } from '@/core/state/ui-store'
import { useSocialDocked } from '@/features/social/hooks/use-social-docked'
import { replaceUnderSocial } from '@/features/social/hooks/use-social-history'

import { isGameflowPhase, resolveGameflowNavigation } from '../lib/resolve-gameflow-navigation'

import type { ConnectedGameflowRoute, GameflowNavigationState } from './use-gameflow-navigation-types'
import type { GameflowPhase } from '@/core/state/gameflow-store'

const TRANSITION_DURATION_MS = 300
const TRANSITION_TICK_MS = 50

let currentTimestamp = Date.now()
const timestampSubscribers = new Set<() => void>()
let timestampInterval: ReturnType<typeof setInterval> | null = null

function subscribeToTimestampUpdates(onStoreChange: () => void): () => void {
  timestampSubscribers.add(onStoreChange)

  if (timestampInterval === null) {
    timestampInterval = setInterval(() => {
      currentTimestamp = Date.now()

      timestampSubscribers.forEach((listener) => {
        listener()
      })
    }, TRANSITION_TICK_MS)
  }

  return () => {
    timestampSubscribers.delete(onStoreChange)

    if (timestampSubscribers.size === 0 && timestampInterval !== null) {
      clearInterval(timestampInterval)
      timestampInterval = null
    }
  }
}

function getCurrentTimestamp(): number {
  return currentTimestamp
}

function readPreviousPhase(phase: GameflowPhase | null, isOtherGame: boolean, isLeftGame: boolean): GameflowPhase | null {
  if (isOtherGame) {
    return null
  }

  return isLeftGame ? 'ChampSelect' : phase
}

export function useGameflowNavigation(): GameflowNavigationState {
  const transport = useSharedLCUTransport()
  const navigate = useNavigate()
  const { history } = useRouter()
  const docked = useSocialDocked()
  const pathname = useRouterState({
    select: (state) => {
      return state.location.pathname
    },
  })
  const previousPhase = useRef<GameflowPhase | null>(null)
  // The last game in champ select, and the one the player left with Back
  const lastGame = useRef<number | null>(null)
  const leftGame = useRef<number | null>(null)
  const previousPathname = useRef(pathname)
  const transitionTargetRef = useRef<ConnectedGameflowRoute | null>(null)
  const transitionStartedAtRef = useRef<number | null>(null)
  const now = useSyncExternalStore(subscribeToTimestampUpdates, getCurrentTimestamp, getCurrentTimestamp)

  const gameflowQuery = useQuery(createLcuQueryOptions(gameflowPhaseDescriptor, transport))
  // The LCU creates the session just before the phase turns ChampSelect, so the skip is known in time
  const champSelectQuery = useQuery(createLcuQueryOptions(champSelectSessionDescriptor, transport))

  useLcuObserverSync(gameflowPhaseDescriptor, transport)
  useLcuObserverSync({ ...champSelectSessionDescriptor, isUpdatesOnly: champSelectQuery.isSuccess }, transport)

  const phase = gameflowQuery.data ?? null
  // Loading or reconnecting straight into the phase, it waits for the session on its way: it says whether the client skips
  // Champ select. Live, the session is always there first
  const isSessionComing =
    phase === 'ChampSelect' &&
    previousPhase.current !== 'ChampSelect' &&
    (champSelectQuery.isPending || (champSelectQuery.isFetching && champSelectQuery.isStale))
  const nextPhase = isSessionComing ? previousPhase.current : phase
  const gameId = nextPhase === 'ChampSelect' ? champSelectQuery.data?.gameId || null : null
  const isOtherGame = gameId !== null && lastGame.current !== null && gameId !== lastGame.current
  const isLeftGame = gameId !== null && gameId === leftGame.current
  const navigation = resolveGameflowNavigation({
    nextPhase,
    pathname,
    // The phase alone misses a game that started while the connection was lost, and one left before the cache was cleared
    previousPhase: readPreviousPhase(previousPhase.current, isOtherGame, isLeftGame),
    skipsChampSelect: champSelectQuery.data?.skipChampionSelect === true,
  })

  useEffect(() => {
    // No phase: the cache was cleared (closing the connection-lost modal), so the next one is where the client is,
    // Even the route the last transition went to
    if (nextPhase === null) {
      previousPhase.current = null
      transitionTargetRef.current = null
      transitionStartedAtRef.current = null

      return
    }

    if (isGameflowPhase(nextPhase) && previousPhase.current !== nextPhase) {
      previousPhase.current = nextPhase
    }
  }, [nextPhase, previousPhase])

  useEffect(() => {
    if (gameId !== null) {
      lastGame.current = gameId
    }

    if (pathname === '/connected/champ-select') {
      leftGame.current = null
    } else if (gameId !== null && previousPathname.current === '/connected/champ-select') {
      leftGame.current = gameId
    }

    previousPathname.current = pathname
  }, [gameId, pathname])

  const openRoute = useEffectEvent((to: ConnectedGameflowRoute) => {
    transitionTargetRef.current = to
    transitionStartedAtRef.current = Date.now()

    if (to === '/connected/champ-select') {
      const { openChat, setLobbyInviteOverlayOpen, setOpenChat, setSocialOpen } = useUiStore.getState()

      setLobbyInviteOverlayOpen(false)
      setSocialOpen(false)

      // Beside the screens, Social and its chat cover nothing
      if (!docked) {
        setOpenChat({ ...openChat, open: false })
      }
    }

    replaceUnderSocial(history, () => {
      void navigate({ replace: true, to })
    })
  })

  // Here and not from the transition's window: a background tab's timers are too slow to catch those 300ms
  useEffect(() => {
    if (navigation.shouldNavigate && navigation.targetRoute) {
      openRoute(navigation.targetRoute)
    }
  }, [navigation.shouldNavigate, navigation.targetRoute])

  const transitionTarget =
    transitionTargetRef.current !== null &&
    transitionStartedAtRef.current !== null &&
    now - transitionStartedAtRef.current < TRANSITION_DURATION_MS
      ? transitionTargetRef.current
      : null

  useEffect(() => {
    if (transitionTarget === null || transitionTarget !== pathname) {
      return undefined
    }

    const timer = setTimeout(() => {
      transitionTargetRef.current = null
      transitionStartedAtRef.current = null
    }, 300)

    return () => {
      return clearTimeout(timer)
    }
  }, [pathname, transitionTarget])

  const isTransitioning = transitionTarget !== null

  return {
    isTransitioning,
    phase: isGameflowPhase(nextPhase) ? nextPhase : null,
    transitionTarget,
  }
}
