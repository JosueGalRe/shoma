import { getModeFromLcuGameMode, getModeFromQueueId } from '@/features/modes/mode-engine'

import type { ChampSelectSession } from './champ-select-actions'

// The modes the client has its companion picker in (rcp-fe-lol-champ-select). ARAM's other variants have none
const COMPANION_GAME_MODES: ReadonlySet<string> = new Set(['ARAM', 'KINGPORO', 'KIWI'])

export function supportsCompanions(gameMode: string): boolean {
  return COMPANION_GAME_MODES.has(gameMode)
}

// Whether a queue known to be ARAM's or Arena's is said to be of another mode, or another's to be of one of them. What
// Either leaves unknown contradicts nothing
export function contradictsQueue(queueId: number | undefined, gameMode: string | undefined): boolean {
  const known = getModeFromQueueId(queueId)
  const said = supportsCompanions(gameMode ?? '') ? 'aram' : getModeFromLcuGameMode(gameMode)

  return (
    known !== null &&
    said !== null &&
    known !== said &&
    [known, said].some((mode) => {
      return mode === 'aram' || mode === 'arena'
    })
  )
}

export function findLocalMember({ localPlayerCellId, myTeam }: ChampSelectSession) {
  return myTeam?.find(({ cellId }) => {
    return cellId === localPlayerCellId
  })
}

// Whether the client has the loadout there at all: not for who spectates, which is also who isn't in the team, and not while
// ARAM's cards are being picked
export function hasLoadout(session: ChampSelectSession | null): boolean {
  if (!session || session.isSpectating || !findLocalMember(session)) {
    return false
  }

  return !(session.allowSubsetChampionPicks && session.timer?.phase === 'BAN_PICK')
}

// No longer once the game is starting
export function canChangeLoadout(session: ChampSelectSession | null): boolean {
  const phase = session?.timer?.phase

  return hasLoadout(session) && Boolean(phase) && phase !== 'GAME_STARTING'
}

// The client's emote button waits for the player's pick too, or for their champion where they have none to make
export function canChangeEmotes(session: ChampSelectSession | null): boolean {
  if (!session || !canChangeLoadout(session)) {
    return false
  }

  const picks = (session.actions ?? []).flat().filter((action) => {
    return action.type === 'pick' && action.actorCellId === session.localPlayerCellId
  })

  if (picks.length > 0) {
    return picks.every(({ completed }) => {
      return completed
    })
  }

  return Boolean(findLocalMember(session)?.championId)
}
