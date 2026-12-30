import { type Accessor, createEffect, createMemo, createSignal } from 'solid-js'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { champSelectSessionDescriptor, createLcuQueryOptions, gameflowPhaseDescriptor } from '@/core/lcu/queries'
import { pathToScreen, screenToPath, useNavigationStore } from '@/core/navigation'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useUiStore } from '@/core/state/ui-store'
import { useSocialDocked } from '@/features/social/hooks/use-social-docked'

import { isGameflowPhase, resolveGameflowNavigation } from '../lib/resolve-gameflow-navigation'

import type { ConnectedGameflowRoute } from './use-gameflow-navigation-types'
import type { GameflowPhase } from '@/core/state/gameflow-store'

const TRANSITION_DURATION_MS = 300

export interface SolidGameflowNavigationState {
  isTransitioning: Accessor<boolean>
  phase: Accessor<GameflowPhase | null>
  transitionTarget: Accessor<ConnectedGameflowRoute | null>
}

function readPreviousPhase(phase: GameflowPhase | null, isOtherGame: boolean, isLeftGame: boolean): GameflowPhase | null {
  if (isOtherGame) {
    return null
  }

  return isLeftGame ? 'ChampSelect' : phase
}

export function useGameflowNavigation(): SolidGameflowNavigationState {
  const transport = useSharedLCUTransport()
  const navigation = useNavigationStore()
  const docked = useSocialDocked()
  const [transitionTarget, setTransitionTarget] = createSignal<ConnectedGameflowRoute | null>(null)
  let transitionTimer: ReturnType<typeof setTimeout> | null = null

  // The last phase and champ select game seen; tracked imperatively across phase transitions
  let previousPhase: GameflowPhase | null = null
  let lastGame: number | null = null
  let leftGame: number | null = null
  let previousPathname = screenToPath(useNavigationStore.getState().screen)

  const pathname = createMemo(() => {
    return screenToPath(navigation.screen)
  })

  const gameflowQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowPhaseDescriptor, transport())
  })
  // The LCU creates the session just before the phase turns ChampSelect, so the skip is known in time
  const champSelectQuery = useQuery(() => {
    return createLcuQueryOptions(champSelectSessionDescriptor, transport())
  })

  useLcuObserverSync(gameflowPhaseDescriptor, transport)

  useLcuObserverSync(() => {
    return { ...champSelectSessionDescriptor, isUpdatesOnly: champSelectQuery.isSuccess }
  }, transport)

  const nextPhase = createMemo(() => {
    const phase = readQueryData(gameflowQuery) ?? null
    // Loading or reconnecting straight into the phase, it waits for the session on its way: it says whether the client skips
    // Champ select. Live, the session is always there first
    const isSessionComing =
      phase === 'ChampSelect' &&
      previousPhase !== 'ChampSelect' &&
      (champSelectQuery.isPending || (champSelectQuery.isFetching && champSelectQuery.isStale))

    return isSessionComing ? previousPhase : phase
  })

  const gameId = createMemo(() => {
    return nextPhase() === 'ChampSelect' ? readQueryData(champSelectQuery)?.gameId || null : null
  })

  const resolvedNavigation = createMemo(() => {
    const currentPhase = nextPhase()
    const currentGameId = gameId()
    const isOtherGame = currentGameId !== null && lastGame !== null && currentGameId !== lastGame
    const isLeftGame = currentGameId !== null && currentGameId === leftGame

    return resolveGameflowNavigation({
      nextPhase: currentPhase,
      pathname: pathname(),
      // The phase alone misses a game that started while the connection was lost, and one left before the cache was cleared
      previousPhase: readPreviousPhase(previousPhase, isOtherGame, isLeftGame),
      skipsChampSelect: readQueryData(champSelectQuery)?.skipChampionSelect === true,
    })
  })

  function clearTransitionTimer(): void {
    if (transitionTimer !== null) {
      clearTimeout(transitionTimer)
      transitionTimer = null
    }
  }

  function scheduleTransitionEnd(): void {
    clearTransitionTimer()

    transitionTimer = setTimeout(() => {
      transitionTimer = null
      setTransitionTarget(null)
    }, TRANSITION_DURATION_MS)
  }

  createEffect(nextPhase, (currentPhase) => {
    // No phase: the cache was cleared (closing the connection-lost modal), so the next one is where the client is
    if (currentPhase === null) {
      previousPhase = null
      clearTransitionTimer()
      setTransitionTarget(null)

      return
    }

    if (isGameflowPhase(currentPhase) && previousPhase !== currentPhase) {
      previousPhase = currentPhase
    }
  })

  createEffect(
    () => {
      return { currentGameId: gameId(), currentPath: pathname() }
    },
    ({ currentGameId, currentPath }) => {
      if (currentGameId !== null) {
        lastGame = currentGameId
      }

      if (currentPath === '/connected/champ-select') {
        leftGame = null
      } else if (currentGameId !== null && previousPathname === '/connected/champ-select') {
        leftGame = currentGameId
      }

      previousPathname = currentPath
    },
  )

  createEffect(
    () => {
      const nav = resolvedNavigation()

      return { isDocked: docked(), targetRoute: nav.shouldNavigate ? nav.targetRoute : null }
    },
    ({ isDocked, targetRoute }) => {
      if (!targetRoute) {
        return undefined
      }

      setTransitionTarget(targetRoute)
      scheduleTransitionEnd()

      if (targetRoute === '/connected/champ-select') {
        const { openChat, setLobbyInviteOverlayOpen, setOpenChat, setSocialOpen } = useUiStore.getState()

        setLobbyInviteOverlayOpen(false)
        setSocialOpen(false)

        // Beside the screens, Social and its chat cover nothing
        if (!isDocked) {
          setOpenChat({ ...openChat, open: false })
        }
      }

      navigation.replaceScreen(pathToScreen(targetRoute))

      return () => {
        clearTransitionTimer()
      }
    },
  )

  const phase = createMemo<GameflowPhase | null>(() => {
    const current = nextPhase()

    return isGameflowPhase(current) ? current : null
  })

  const isTransitioning = createMemo(() => {
    return transitionTarget() !== null
  })

  return {
    isTransitioning,
    phase,
    transitionTarget,
  }
}
