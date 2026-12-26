import { type QueueRestriction, readDisplayName } from '@/core/lcu/parsers/lobby'
import { type GameMode, getModeRules } from '@/features/modes/mode-engine'

import { canInviteOthers, isPartyFull } from '../utils/lobby-invites'
import { resolveLobbySelectors } from '../utils/lobby-selectors'

import type { LobbyInvite, LobbyMember, LobbyQueueStatus, LobbyRolePreferences, LobbySentInvite } from '../lobby-store'
import type { CustomLobby } from '@/core/lcu/parsers/custom-lobby'
import type { SummonerId } from '@/core/types/branded'

export interface CurrentSummonerPayload {
  displayName?: string
  gameName?: string
  name?: string
  profileIconId?: number
  summonerId?: SummonerId
  tagLine?: string
}

export interface LobbyViewModelInputs {
  canStartActivity: boolean
  // A custom game's teams, null in any other lobby
  custom: CustomLobby | null
  gameflowPhase: string | null
  lobbyCreationTime: number | null
  lobbyMembers: LobbyMember[] | null
  liveLobbyMode: GameMode | null
  liveLobbyQueueId: number | null
  stickyMembers: LobbyMember[]
  stickyMode: GameMode
  queueStatus: LobbyQueueStatus
  restrictions: QueueRestriction[]
  // Whether the lobby asks for positions and for Swift Play's options, null when the client doesn't say
  showsPositions: boolean | null
  showsSlots: boolean | null
  isLobbyGracePeriodActive: boolean
  currentSummoner: CurrentSummonerPayload | null
  summonersById: Record<SummonerId, CurrentSummonerPayload>
  iconUrls: Record<number, string | null>
  invites: LobbyInvite[] | null
  partyType: string | null
  dodgePenalty: number
  isConnected: boolean
  sentInvites: LobbySentInvite[] | null
}

export interface LobbyViewModel {
  members: LobbyMember[]
  mode: GameMode
  queueId: number | null
  partyType: string | null
  queueStatus: LobbyQueueStatus
  isQuickPlay: boolean
  requiresRoles: boolean
  rolePreferences: LobbyRolePreferences
  isOwner: boolean
  canInvite: boolean
  canJoinQueue: boolean
  hasLobby: boolean
  isLobbyFull: boolean
  invites: LobbyInvite[]
  lobbyCreationTime: number | null
  restrictions: QueueRestriction[]
  sentInvites: LobbySentInvite[]
  dodgePenalty: number
}

function getLocalRolePreferences(members: LobbyMember[]): LobbyRolePreferences {
  const localMember = members.find((member) => {
    return member.isLocalMember
  })

  if (!localMember) {
    return {
      first: 'UNSELECTED',
      second: 'UNSELECTED',
    }
  }

  return {
    fifth: localMember.fifthPositionPreference,
    first: localMember.firstPositionPreference,
    fourth: localMember.fourthPositionPreference,
    second: localMember.secondPositionPreference,
    third: localMember.thirdPositionPreference,
  }
}

function getMembersForDisplay(inputs: LobbyViewModelInputs): LobbyMember[] {
  if (inputs.gameflowPhase === 'None') {
    return []
  }

  if (inputs.gameflowPhase === 'ChampSelect') {
    return inputs.stickyMembers
  }

  if (inputs.lobbyMembers && inputs.lobbyMembers.length > 0) {
    return inputs.lobbyMembers
  }

  return inputs.stickyMembers
}

export function createLobbyViewModel(inputs: LobbyViewModelInputs): LobbyViewModel {
  let mode: GameMode

  if (inputs.liveLobbyMode) {
    mode = inputs.liveLobbyMode
  } else if (inputs.stickyMembers.length > 0 || inputs.queueStatus.isSearching) {
    mode = inputs.stickyMode
  } else {
    mode = 'normal-draft'
  }

  const membersForDisplay = getMembersForDisplay(inputs)

  const membersWithCurrentSummoner = membersForDisplay.map((member) => {
    if (member.displayName === 'Unknown summoner' && member.isLocalMember && inputs.currentSummoner) {
      return { ...member, displayName: readDisplayName(inputs.currentSummoner) }
    }

    return member
  })

  const membersWithSummoners = membersWithCurrentSummoner.map((member) => {
    const summoner = inputs.summonersById[member.summonerId] ?? null
    const enrichedName = summoner ? readDisplayName(summoner) : member.displayName
    const enrichedIconId = summoner?.profileIconId ?? null

    return {
      ...member,
      displayName: member.displayName === 'Unknown summoner' ? enrichedName : member.displayName,
      profileIconId: member.profileIconId ?? enrichedIconId,
    }
  })

  const members = membersWithSummoners.map((member) => {
    return {
      ...member,
      iconUrl: member.profileIconId === null ? member.iconUrl : (inputs.iconUrls[member.profileIconId] ?? member.iconUrl),
    }
  })

  const memberCount = members.length
  const modeRules = getModeRules(mode)
  const party = { custom: inputs.custom, members, mode, queueId: inputs.liveLobbyQueueId }
  const isOwner = Boolean(
    members.find((member) => {
      return member.isLocalMember
    })?.isLeader,
  )
  const rolePreferences = getLocalRolePreferences(members)
  const { isQuickPlay, requiresRoles } = resolveLobbySelectors({
    mode,
    showsPositions: inputs.showsPositions,
    showsSlots: inputs.showsSlots,
  })
  const hasValidRoleSelection =
    !requiresRoles ||
    (rolePreferences.first !== 'UNSELECTED' && (rolePreferences.first === 'FILL' || rolePreferences.second !== 'UNSELECTED'))
  const canJoinQueue =
    isOwner &&
    inputs.isConnected &&
    !inputs.queueStatus.isSearching &&
    !inputs.isLobbyGracePeriodActive &&
    memberCount >= modeRules.minPartySize &&
    inputs.dodgePenalty <= 0 &&
    hasValidRoleSelection &&
    // As in the client, any restriction blocks the search, even while the lobby still says it can start
    inputs.canStartActivity &&
    inputs.restrictions.length === 0
  const isInGame = inputs.gameflowPhase === 'InProgress'
  const hasLobby = !isInGame && (members.length > 0 || inputs.queueStatus.isSearching || inputs.isLobbyGracePeriodActive)

  return {
    canInvite: canInviteOthers(party, inputs.queueStatus.isSearching),
    canJoinQueue,
    dodgePenalty: inputs.dodgePenalty,
    hasLobby,
    invites: inputs.invites ?? [],
    isLobbyFull: isPartyFull(party),
    isOwner,
    isQuickPlay,
    lobbyCreationTime: hasLobby ? inputs.lobbyCreationTime : null,
    members,
    mode,
    partyType: inputs.partyType,
    queueId: inputs.liveLobbyQueueId,
    queueStatus: inputs.queueStatus,
    requiresRoles,
    restrictions: inputs.restrictions,
    rolePreferences,
    sentInvites: inputs.sentInvites ?? [],
  }
}
