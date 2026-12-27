import { type GameMode, resolveGameMode } from '@/features/modes/mode-engine'

import { type ChampSelectSession, deriveChampSelectState } from './champ-select-actions'

import type { GameQueue } from '@/core/lcu/parsers/game-queues'
import type { GameflowSession } from '@/core/lcu/parsers/gameflow'

export interface ChampSelectMap {
  // Null until the client says
  id: number | null
  mode: GameMode
  // The client has no rune tools for this selection
  suppressesRunes: boolean
}

// What a rune page is recommended for: another of any of these and it's not the page the player chose
export interface RuneTarget {
  championId: number
  gameId: number | null
  mapId: number | null
  position: string
  suppressesRunes: boolean
}

// The client's own word on it, past what's on screen, for as long as it's being written for
export interface LiveRuneTarget {
  // Whether all it has said since is of that one
  isStill: (target: RuneTarget) => boolean
  refreshMap: () => Promise<void>
  refreshSession: () => Promise<void>
  stop: () => void
}

// The modes said of the session's queue, the best word first. More than one, and nobody can tell which it is
export function readGameModes({
  gameflow,
  queue,
  session,
}: {
  gameflow: GameflowSession | null
  queue: GameQueue | undefined
  session: ChampSelectSession | null
}): string[] {
  // Entering champ select, the last game's queue is still there for a moment
  const gameflowQueue = gameflow?.queue?.id === session?.queueId ? gameflow?.queue : null
  const modes = [session?.gameMode, queue?.gameMode, gameflowQueue?.gameMode].flatMap((gameMode) => {
    return gameMode || []
  })

  return [...new Set(modes)]
}

// Whether the gameflow session is of this game: entering champ select it still brings the last one's for a moment. By
// The game's id, else by its queue; null when neither says
function isSameGame(session: ChampSelectSession | null, gameflow: GameflowSession | null): boolean | null {
  const gameId = session?.gameId || null
  const queueId = session?.queueId || null
  const gameflowGameId = gameflow?.gameId || null
  const gameflowQueueId = gameflow?.queue?.id || null

  if (gameId !== null && gameflowGameId !== null) {
    return gameId === gameflowGameId
  }

  return queueId !== null && gameflowQueueId !== null ? queueId === gameflowQueueId : null
}

function isMayhem(queue: GameflowSession['queue'] | undefined): boolean {
  return queue?.id === 2400 || queue?.gameMode === 'KIWI'
}

export function isMayhemSession(session: ChampSelectSession): boolean {
  return session.queueId === 2400 || session.gameMode === 'KIWI'
}

export function hasRuneMap(session: ChampSelectSession | null, gameflow: GameflowSession | null): boolean {
  return isSameGame(session, gameflow) === true && (Boolean(gameflow?.map) || isMayhem(gameflow?.queue))
}

// A different game's map cannot revoke what the client told us about this one.
export function runeSuppression(
  session: ChampSelectSession | null,
  gameflow: GameflowSession | null,
  previous: GameflowSession | null = null,
): GameflowSession | null {
  if (hasRuneMap(session, gameflow)) {
    return gameflow?.map?.suppressesRunes || isMayhem(gameflow?.queue) ? gameflow : null
  }

  return isSameGame(session, previous) ? previous : null
}

export function resolveChampSelectMap({
  gameflow,
  isLoading,
  previous,
  queue,
  session,
}: {
  gameflow: GameflowSession | null
  isLoading: boolean
  previous?: GameflowSession | null
  queue: GameQueue | undefined
  session: ChampSelectSession | null
}): ChampSelectMap {
  const isCurrent = isSameGame(session, gameflow)
  const map = gameflow?.map ?? null
  const mode = resolveGameMode({
    benchEnabled: session?.benchEnabled ?? (session?.benchChampions?.length ?? 0) > 0,
    gameMode: readGameModes({ gameflow, queue, session })[0],
    mapId: session?.mapId,
    queueId: session?.queueId,
  })
  // As in the client, Summoner's Rift when nothing says; not before it's had the chance
  const lastId = isLoading ? null : 11

  return {
    id:
      (isCurrent ? map?.id : undefined) ??
      queue?.mapId ??
      session?.mapId ??
      (mode === 'aram' ? 12 : undefined) ??
      (isCurrent === null ? map?.id : undefined) ??
      lastId,
    mode,
    // Both ARAM queues resolve to 'aram'. Mayhem can be known before the map properties arrive.
    suppressesRunes:
      !session ||
      mode === 'arena' ||
      isMayhemSession(session) ||
      queue?.gameMode === 'KIWI' ||
      runeSuppression(session, gameflow, previous) !== null,
  }
}

// Partial sessions may omit the phase. Only an explicit lock ends a rune write.
export function isRunePhaseLocked(session: ChampSelectSession | null | undefined): boolean {
  const phase = session?.timer?.phase

  return phase === 'GAME_STARTING' || (phase === 'BAN_PICK' && session?.allowSubsetChampionPicks === true)
}

export function readRuneTarget(session: ChampSelectSession | null, map: ChampSelectMap): RuneTarget {
  const { currentAction, localPlayerCellId, team } = deriveChampSelectState(session)
  const local = team.find((member) => {
    return member.cellId === localPlayerCellId
  })
  const hoveredId = currentAction?.type === 'pick' ? currentAction.championId : 0

  return {
    championId: local?.championId || local?.championPickIntent || hoveredId,
    gameId: session?.gameId ?? null,
    mapId: map.id,
    position: local?.assignedPosition?.toUpperCase() ?? '',
    suppressesRunes: map.suppressesRunes,
  }
}

export function isSameRuneTarget(left: RuneTarget, right: RuneTarget): boolean {
  return (
    left.championId === right.championId &&
    left.gameId === right.gameId &&
    left.mapId === right.mapId &&
    left.position === right.position &&
    left.suppressesRunes === right.suppressesRunes
  )
}
