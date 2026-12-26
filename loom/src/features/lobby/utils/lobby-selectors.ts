import { getModeRules } from '@/features/modes/mode-engine'

import { lacksChampion, type QuickPlayPart } from './quick-play-slots'

import type { GameQueue } from '@/core/lcu/parsers/game-queues'
import type { LobbySession } from '@/core/lcu/queries'
import type { GameMode } from '@/features/modes/mode-engine'

export interface LobbySelectors {
  // Swift Play's two options
  isQuickPlay: boolean
  requiresRoles: boolean
}

type SelectorsLobby = Pick<LobbySession, 'mode' | 'queueId' | 'showsPositions' | 'showsSlots'>

// The lobby's own word on each, or its queue's where it doesn't say
export function readSelectorFlags(lobby: SelectorsLobby | null, queues: readonly GameQueue[]) {
  const queue = queues.find(({ id }) => {
    return id === lobby?.queueId
  })

  return {
    showsPositions: lobby?.showsPositions ?? queue?.showPositionSelector ?? null,
    showsSlots: lobby?.showsSlots ?? queue?.showQuickPlaySlotSelection ?? null,
  }
}

// What the lobby lets its players choose: each on its own, guessed from the mode where neither says
export function resolveLobbySelectors({
  mode,
  showsPositions,
  showsSlots,
}: { mode: GameMode } & ReturnType<typeof readSelectorFlags>): LobbySelectors {
  const isQuickPlay = showsSlots ?? mode === 'swiftplay'

  return { isQuickPlay, requiresRoles: showsPositions ?? (!isQuickPlay && getModeRules(mode).requiresRoleSelection) }
}

function readLobbySelectors(lobby: SelectorsLobby, queues: readonly GameQueue[]): LobbySelectors {
  return resolveLobbySelectors({ mode: lobby.mode, ...readSelectorFlags(lobby, queues) })
}

// What a screen picks: the positions, or a part of one of Swift Play's options
export interface LobbyPick {
  option?: number
  part?: QuickPlayPart
  selector: keyof LobbySelectors
}

// Whether the local player may, as the lobby opens those screens
export function canPick(
  { option = 0, part, selector }: LobbyPick,
  lobby: LobbySession,
  { isSearching, queues }: { isSearching: boolean; queues: readonly GameQueue[] },
): boolean {
  const local = lobby.members.find(({ isLocalMember }) => {
    return isLocalMember
  })

  return (
    local !== undefined &&
    !isSearching &&
    readLobbySelectors(lobby, queues)[selector] &&
    !lacksChampion(local.quickPlaySlots, option, part)
  )
}
