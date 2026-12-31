import type {
  ConnectedGameflowRoute,
  GameflowNavigationResult,
  ResolveGameflowNavigationInput,
} from './resolve-gameflow-navigation-types'
import type { GameflowPhase } from '@/core/state/gameflow-store'

const CONNECTED_GAMEFLOW_ROUTES: readonly ConnectedGameflowRoute[] = ['/connected/lobby', '/connected/champ-select']

const CONNECTED_GAMEFLOW_ROUTE_SET = new Set<string>(CONNECTED_GAMEFLOW_ROUTES)

// The lobby's own screens stay open through its phases, but champ select's timer doesn't wait for them
const LOBBY_SCREENS: ReadonlySet<string> = new Set([
  '/connected/create-lobby',
  '/connected/quick-play',
  '/connected/select-position',
])

const GAMEFLOW_ROUTE_BY_PHASE = {
  ChampSelect: '/connected/champ-select',
  InProgress: '/connected/lobby',
  Lobby: '/connected/lobby',
  Matchmaking: '/connected/lobby',
  None: '/connected/lobby',
  ReadyCheck: null,
} satisfies Record<GameflowPhase, ConnectedGameflowRoute | null>

export function isGameflowPhase(value: string | null): value is GameflowPhase {
  return value !== null && value in GAMEFLOW_ROUTE_BY_PHASE
}

export function isMatchInProgress(phase: string | null): boolean {
  return phase === 'GameStart' || phase === 'InProgress' || phase === 'Reconnect'
}

export function isPostGamePhase(phase: string | null): boolean {
  return phase === 'WaitingForStats' || phase === 'PreEndOfGame' || phase === 'EndOfGame'
}

export function resolveGameflowNavigation({
  connectedRoutes = ['/connected/lobby', '/connected/champ-select'],
  nextPhase,
  pathname,
  previousPhase,
  skipsChampSelect = false,
}: ResolveGameflowNavigationInput): GameflowNavigationResult {
  // The client closes champ select at GameStart, before InProgress arrives, and post-game screens live under /connected/lobby.
  if (
    (isMatchInProgress(nextPhase) || isPostGamePhase(nextPhase)) &&
    (pathname === '/connected/champ-select' || LOBBY_SCREENS.has(pathname))
  ) {
    return { shouldNavigate: true, targetRoute: GAMEFLOW_ROUTE_BY_PHASE.InProgress }
  }

  // Reached again with Back, as the one the lobby was created from stays behind champ select
  const isLeftBehind = nextPhase === 'ChampSelect' && LOBBY_SCREENS.has(pathname)

  if (!isGameflowPhase(nextPhase) || (previousPhase === nextPhase && !isLeftBehind)) {
    return { shouldNavigate: false, targetRoute: null }
  }

  const canNavigateFromRoute = connectedRoutes.includes(pathname) || CONNECTED_GAMEFLOW_ROUTE_SET.has(pathname) || isLeftBehind

  if (!canNavigateFromRoute) {
    return { shouldNavigate: false, targetRoute: null }
  }

  const targetRoute = nextPhase === 'ChampSelect' && skipsChampSelect ? null : GAMEFLOW_ROUTE_BY_PHASE[nextPhase]

  if (!targetRoute || targetRoute === pathname) {
    return { shouldNavigate: false, targetRoute: null }
  }

  return { shouldNavigate: true, targetRoute }
}
