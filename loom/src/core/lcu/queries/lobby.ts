import { LcuPaths } from '@shoma/protocol-contract'
import { type InferOutput, string } from 'valibot'

import { parseOrNull, unknownArray } from '../parsers/base'
import { parseAvailableBots, parseCustomLobby, parseRecommendedPositions } from '../parsers/custom-lobby'
import { type GameflowSession, parseGameflowSession } from '../parsers/gameflow'
import { parseInvites } from '../parsers/invites'
import {
  emptyLobbyQueueStatus,
  parseLobbyMembers,
  parseLobbyMode,
  parseLobbyQueueId,
  parseLobbySelectors,
  parseLobbySentInvites,
  parsePartyType,
  parseQueueEligibility,
  parseQueueStatus,
  parseScarcePositions,
} from '../parsers/lobby'
import { parseQueueSearchState, type QueueSearchState } from '../parsers/queue'
import { parseReadyCheck } from '../parsers/ready-check'

import { lcuQueryKey } from './descriptor-utils'

import type { LcuQueryDescriptor } from './descriptor-types'

const emptyLobbyMembers: ReturnType<typeof parseLobbyMembers> = {
  localSummonerId: null,
  members: [],
  partyId: null,
}

const emptyLobbySession = {
  ...emptyLobbyMembers,
  canStartActivity: true,
  custom: null,
  mode: 'normal-draft' as const,
  partyType: null satisfies string | null,
  queueId: null satisfies number | null,
  restrictions: [],
  scarcePositions: [],
  showsPositions: null satisfies boolean | null,
  showsSlots: null satisfies boolean | null,
}

export const lobbySessionDescriptor = {
  notFoundValue: emptyLobbySession,
  parse: (content: unknown) => {
    const parsed = parseLobbyMembers(content, {}, null)
    const mode = parseLobbyMode(content)
    const partyType = parsePartyType(content)
    const queueId = parseLobbyQueueId(content)
    const scarcePositions = parseScarcePositions(content)

    return {
      ...parseLobbySelectors(content),
      ...parseQueueEligibility(content),
      custom: parseCustomLobby(content),
      localSummonerId: parsed.localSummonerId,
      members: parsed.members,
      mode,
      partyId: parsed.partyId,
      partyType,
      queueId,
      scarcePositions,
    }
  },
  path: LcuPaths.lobby.lobby,
  queryKey: lcuQueryKey(LcuPaths.lobby.lobby),
} satisfies LcuQueryDescriptor<
  ReturnType<typeof parseLobbyMembers> &
    ReturnType<typeof parseQueueEligibility> & {
      custom: ReturnType<typeof parseCustomLobby>
      mode: ReturnType<typeof parseLobbyMode>
      partyType: ReturnType<typeof parsePartyType>
      queueId: ReturnType<typeof parseLobbyQueueId>
      scarcePositions: ReturnType<typeof parseScarcePositions>
    }
>

export type LobbySession = NonNullable<ReturnType<typeof lobbySessionDescriptor.parse>>

export const customAvailableBotsDescriptor = {
  notFoundValue: [],
  parse: parseAvailableBots,
  path: LcuPaths.lobby.customAvailableBots,
  queryKey: lcuQueryKey(LcuPaths.lobby.customAvailableBots),
} satisfies LcuQueryDescriptor<ReturnType<typeof parseAvailableBots>>

export const recommendedChampionPositionsDescriptor = {
  parse: parseRecommendedPositions,
  path: LcuPaths.perks.recommendedChampionPositions,
  queryKey: lcuQueryKey(LcuPaths.perks.recommendedChampionPositions),
  staleTime: Infinity,
} satisfies LcuQueryDescriptor<ReturnType<typeof parseRecommendedPositions>>

export const queueDescriptor = {
  notFoundValue: emptyLobbyQueueStatus,
  parse: (content: unknown) => {
    return parseQueueStatus(content, null)
  },
  path: LcuPaths.matchmaking.search,
  queryKey: lcuQueryKey(LcuPaths.matchmaking.search),
} satisfies LcuQueryDescriptor<ReturnType<typeof parseQueueStatus>>

export const invitesDescriptor = {
  parse: parseInvites,
  path: LcuPaths.lobby.receivedInvitations,
  queryKey: lcuQueryKey(LcuPaths.lobby.receivedInvitations),
} satisfies LcuQueryDescriptor<ReturnType<typeof parseInvites>>

export const sentInvitesDescriptor = {
  parse: parseLobbySentInvites,
  path: LcuPaths.lobby.invitations,
  queryKey: lcuQueryKey(LcuPaths.lobby.invitations),
} satisfies LcuQueryDescriptor<ReturnType<typeof parseLobbySentInvites>>

export const readyCheckDescriptor = {
  // Only a missing one says there's none: what fails or can't be read leaves what's known, and the reads on their way
  notFoundValue: null,
  parse: parseReadyCheck,
  path: LcuPaths.matchmaking.readyCheck,
  queryKey: lcuQueryKey(LcuPaths.matchmaking.readyCheck),
  strict: true,
  supersedesReads: true,
} satisfies LcuQueryDescriptor<ReturnType<typeof parseReadyCheck>>

export const queueSearchDescriptor = {
  notFoundValue: {},
  parse: parseQueueSearchState,
  path: LcuPaths.matchmaking.search,
  queryKey: [...lcuQueryKey(LcuPaths.matchmaking.search), 'search-state'] as const,
} satisfies LcuQueryDescriptor<QueueSearchState>

export const gameflowPhaseDescriptor = {
  isUpdatesOnly: true,
  parse: (content: unknown) => {
    return parseOrNull(string(), content)
  },
  path: LcuPaths.gameflow.phase,
  queryKey: lcuQueryKey(LcuPaths.gameflow.phase),
  supersedesReads: true,
} satisfies LcuQueryDescriptor<string>

export const gameflowSessionDescriptor = {
  parse: parseGameflowSession,
  path: LcuPaths.gameflow.session,
  queryKey: lcuQueryKey(LcuPaths.gameflow.session),
} satisfies LcuQueryDescriptor<GameflowSession>

export const recentPlayersDescriptor = {
  parse: (content: unknown) => {
    return parseOrNull(unknownArray, content)
  },
  path: LcuPaths.matchHistory.recentPlayers,
  queryKey: lcuQueryKey(LcuPaths.matchHistory.recentPlayers),
} satisfies LcuQueryDescriptor<InferOutput<typeof unknownArray>>

export const suggestedPlayersDescriptor = {
  parse: (content: unknown) => {
    return parseOrNull(unknownArray, content)
  },
  path: LcuPaths.suggestedPlayers.suggestedPlayers,
  queryKey: lcuQueryKey(LcuPaths.suggestedPlayers.suggestedPlayers),
} satisfies LcuQueryDescriptor<InferOutput<typeof unknownArray>>
