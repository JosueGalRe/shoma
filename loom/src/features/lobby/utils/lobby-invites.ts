import { getModeRules } from '@/features/modes/mode-engine'
import { MULTITEAM_LOBBY_CONFIG } from '@/features/modes/multiteam-lobby'

import type { LobbyMember, LobbySentInvite } from '../lobby-store'
import type { CustomLobby } from '@/core/lcu/parsers/custom-lobby'
import type { GameMode } from '@/features/modes/mode-engine'

export interface InvitingLobby {
  custom: CustomLobby | null
  members: Pick<LobbyMember, 'allowedInviteOthers' | 'isLeader' | 'isLocalMember'>[]
  mode: GameMode
  queueId: number | null
}

export function isPartyFull({ members, mode, queueId }: InvitingLobby): boolean {
  // Arena's lobby holds every team of the game, so its size is the client's table's, not the mode's
  const multiteam = queueId === null ? undefined : MULTITEAM_LOBBY_CONFIG[queueId]

  return members.length >= (multiteam ? multiteam.playerSlotCount * multiteam.subteamCount : getModeRules(mode).maxPartySize)
}

// Whether the local player may bring someone in, as the client decides it: never while searching
export function canInviteOthers(lobby: InvitingLobby, isSearching: boolean): boolean {
  const local = lobby.members.find((member) => {
    return member.isLocalMember
  })

  if (!local || isSearching) {
    return false
  }

  // A custom game goes by what the client says, for its owner too
  return lobby.custom
    ? local.allowedInviteOthers && !lobby.custom.isFull
    : (local.isLeader || local.allowedInviteOthers) && !isPartyFull(lobby)
}

const ENDED_INVITE_STATES = new Set(['Declined', 'Kicked'])

// As the client decides it: only who declined or was kicked can be invited again. One who accepted may not be a member yet
export function isInvited(sentInvites: Pick<LobbySentInvite, 'state' | 'toSummonerId'>[], summonerId: number): boolean {
  return sentInvites.some((invite) => {
    return invite.toSummonerId === summonerId && !ENDED_INVITE_STATES.has(invite.state ?? '')
  })
}
