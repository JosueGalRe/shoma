import {
  type LcuHonorPlayerBody,
  LcuHttpMethod,
  type LcuHttpMethodValue,
  type LcuLobbyCustomBody,
  type LcuLobbyInvitationBody,
  type LcuLobbyPositionPreferencesBody,
  type LcuLobbyQueueBody,
  LcuPaths,
  type LcuQuickplayPlayerSlotsBody,
} from '@shoma/protocol-contract'
import { hashKey, type QueryClient, useQueryClient } from '@tanstack/solid-query'

import { debugError, debugLog } from '@/core/debug'
import { useMutation } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { champSelectSettingsDescriptor, perksCurrentPageDescriptor, perksPagesDescriptor } from './queries/game-data'
import { honorBallotDescriptor } from './queries/honor'
import {
  gameflowPhaseDescriptor,
  invitesDescriptor,
  lobbySessionDescriptor,
  queueDescriptor,
  queueSearchDescriptor,
  readyCheckDescriptor,
  sentInvitesDescriptor,
} from './queries/lobby'
import { chatSettingsDescriptor, friendGroupsDescriptor, friendRequestsDescriptor } from './queries/social'

import type { PerkPage } from './parsers/perks'
import type { ChampSelectSettings, ChatSettings } from './parsers/settings'
import type { SummonerId } from '@/core/types/branded'

type LcuMutationConfig<TVariables> =
  | {
      kind: 'static-body'
      path: string
      body?: unknown
      method?: LcuHttpMethodValue
      invalidateKeys?: readonly (readonly unknown[])[]
    }
  | {
      kind: 'variables-to-body'
      path: string
      bodyFactory: (variables: TVariables) => unknown
      method?: LcuHttpMethodValue
      invalidateKeys?: readonly (readonly unknown[])[]
    }
  | {
      kind: 'variables-to-path'
      pathFactory: (variables: TVariables) => string
      body?: never
      bodyFactory?: (variables: TVariables) => unknown
      method?: LcuHttpMethodValue
      invalidateKeys?: readonly (readonly unknown[])[]
    }

const lobbyInvalidationKeys = [
  lobbySessionDescriptor.queryKey,
  queueDescriptor.queryKey,
  queueSearchDescriptor.queryKey,
  gameflowPhaseDescriptor.queryKey,
  invitesDescriptor.queryKey,
] as const

function useLcuMutation<TVariables = void>(
  // 'always' for a write checked as it leaves: with the phone offline it fails, instead of leaving later
  config: LcuMutationConfig<TVariables> & {
    // For a write that also fails when what it's for is gone, or that may have gone through all the same
    invalidatesOnError?: boolean
    // Asked right before it's sent; it fails when not
    isWanted?: () => boolean
    mutationKey?: readonly string[]
    networkMode?: 'always'
    // Done as the client takes it, without waiting for what it invalidates to be read again
    skipsReads?: boolean
    // What's being read as it's answered may be from before it: read anew, even what nothing has been read of yet, which
    // Invalidating leaves to the read on its way
    supersedesReads?: boolean
  },
) {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()

  async function invalidate() {
    await Promise.all(
      (config.invalidateKeys ?? []).map((key) => {
        if (config.supersedesReads) {
          void queryClient.cancelQueries({ queryKey: key })
        }

        return queryClient.invalidateQueries({ queryKey: key })
      }),
    )
  }

  return useMutation<unknown, Error, TVariables>(() => {
    return {
      mutationFn: async (variables: TVariables) => {
        const currentTransport = transport()
        let path: string

        if (config.kind === 'variables-to-path') {
          path = config.pathFactory(variables)
        } else {
          ;({ path } = config)
        }

        let body: unknown

        if (config.kind === 'variables-to-body' || config.kind === 'variables-to-path') {
          body = config.bodyFactory?.(variables)
        } else if (config.kind === 'static-body') {
          ;({ body } = config)
        } else {
          body = undefined
        }

        debugLog('[Mimic] LCU mutation:', { body, method: config.method, path })

        if (!currentTransport) {
          debugError('[Mimic] LCU mutation failed: no transport')
          throw new Error('No transport')
        }

        if (config.isWanted?.() === false) {
          throw new Error(`LCU request no longer wanted: ${path}`)
        }

        const result =
          config.isWanted && config.mutationKey?.[0] === perkPageWritesKey[0]
            ? await currentTransport.request(path, config.method, body, config.isWanted)
            : await currentTransport.request(path, config.method, body)

        debugLog('[Mimic] LCU mutation response:', { content: result.content, path, status: result.status })

        if (result.status < 200 || result.status >= 300) {
          debugError('[Mimic] LCU mutation error:', { content: result.content, path, status: result.status })
          throw new Error(`LCU request failed (${result.status}): ${path}`)
        }

        return result
      },
      mutationKey: config.mutationKey,
      networkMode: config.networkMode,
      onError: () => {
        if (config.invalidatesOnError) {
          void invalidate()
        }
      },
      onSuccess: () => {
        const reads = invalidate()

        return config.skipsReads ? undefined : reads
      },
    }
  })
}

// Neither waits for the phone to be online again: it could answer another match
export function useAcceptReadyCheck(isWanted?: () => boolean) {
  return useLcuMutation({
    invalidateKeys: [readyCheckDescriptor.queryKey, gameflowPhaseDescriptor.queryKey, queueSearchDescriptor.queryKey],
    isWanted,
    kind: 'static-body',
    method: LcuHttpMethod.POST,
    networkMode: 'always',
    path: LcuPaths.matchmaking.readyCheckAccept,
  })
}

export function useDeclineReadyCheck(isWanted?: () => boolean) {
  return useLcuMutation({
    invalidateKeys: [readyCheckDescriptor.queryKey, gameflowPhaseDescriptor.queryKey, queueSearchDescriptor.queryKey],
    isWanted,
    kind: 'static-body',
    method: LcuHttpMethod.POST,
    networkMode: 'always',
    path: LcuPaths.matchmaking.readyCheckDecline,
  })
}

// The client's end-of-game screen closed: what its footer does when the player leaves it
export function useDismissEndOfGameStats() {
  return useLcuMutation({
    invalidateKeys: [gameflowPhaseDescriptor.queryKey, lobbySessionDescriptor.queryKey],
    kind: 'static-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.endOfGame.dismissStats,
  })
}

export function useHonorPlayer() {
  return useLcuMutation<string>({
    bodyFactory: (recipientPuuid): LcuHonorPlayerBody => {
      return { honorType: 'HEART', recipientPuuid }
    },
    invalidateKeys: [honorBallotDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.honor.honorPlayer,
  })
}

export function useSubmitHonorBallot() {
  return useLcuMutation({
    invalidateKeys: [honorBallotDescriptor.queryKey, gameflowPhaseDescriptor.queryKey],
    kind: 'static-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.honor.submitBallot,
  })
}

export function useRefreshHonorBallot() {
  return useLcuMutation({
    invalidateKeys: [honorBallotDescriptor.queryKey],
    kind: 'static-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.honor.ballotRefresh,
  })
}

export function useSkipPreEndOfGame() {
  return useLcuMutation({
    invalidateKeys: [honorBallotDescriptor.queryKey, gameflowPhaseDescriptor.queryKey],
    kind: 'static-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.preEndOfGame.skip,
  })
}

export function useCancelQueue() {
  return useLcuMutation({
    invalidateKeys: [queueDescriptor.queryKey, queueSearchDescriptor.queryKey, gameflowPhaseDescriptor.queryKey],
    kind: 'static-body',
    method: LcuHttpMethod.DELETE,
    path: LcuPaths.lobby.matchmakingSearch,
  })
}

export function useJoinQueue(body?: LcuLobbyQueueBody) {
  return useLcuMutation({
    body,
    invalidateKeys: lobbyInvalidationKeys,
    kind: 'static-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.lobby.matchmakingSearch,
  })
}

export function useCreateLobby() {
  return useLcuMutation<LcuLobbyCustomBody | LcuLobbyQueueBody>({
    bodyFactory: (body) => {
      return body
    },
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.lobby.lobby,
  })
}

export function useDeleteLobby() {
  return useLcuMutation({
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'static-body',
    method: LcuHttpMethod.DELETE,
    path: LcuPaths.lobby.lobby,
  })
}

export function useInvitePlayer() {
  return useLcuMutation<SummonerId>({
    bodyFactory: (summonerId): LcuLobbyInvitationBody[] => {
      return [{ toSummonerId: summonerId }]
    },
    invalidateKeys: [lobbySessionDescriptor.queryKey, invitesDescriptor.queryKey, sentInvitesDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.lobby.invitations,
  })
}

export function usePromotePlayer() {
  return useLcuMutation<SummonerId>({
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-path',
    method: LcuHttpMethod.POST,
    pathFactory: (summonerId) => {
      return LcuPaths.lobby.memberPromote(summonerId)
    },
  })
}

export function useKickPlayer() {
  return useLcuMutation<SummonerId>({
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-path',
    method: LcuHttpMethod.POST,
    pathFactory: (summonerId) => {
      return LcuPaths.lobby.memberKick(summonerId)
    },
  })
}

// The owner's Grant Invites and Revoke Invites
export function useSetInvitePrivilege() {
  return useLcuMutation<{ allowed: boolean; summonerId: SummonerId }>({
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-path',
    method: LcuHttpMethod.POST,
    pathFactory: ({ allowed, summonerId }) => {
      return allowed ? LcuPaths.lobby.memberGrantInvite(summonerId) : LcuPaths.lobby.memberRevokeInvite(summonerId)
    },
  })
}

export function useChangeRole() {
  return useLcuMutation<LcuLobbyPositionPreferencesBody>({
    bodyFactory: (body) => {
      return body
    },
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.PUT,
    networkMode: 'always',
    path: LcuPaths.lobby.localMemberPositionPreferences,
  })
}

// Swift Play: both options at once, as the client sends them after any change
// The last of these has the options the client was last sent, whichever screen sent them
export const quickPlaySlotWritesKey = ['quick-play-slot-writes'] as const

export function useSetQuickplayPlayerSlots() {
  return useLcuMutation<LcuQuickplayPlayerSlotsBody>({
    bodyFactory: (slots) => {
      return slots
    },
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.PUT,
    mutationKey: quickPlaySlotWritesKey,
    networkMode: 'always',
    path: LcuPaths.lobby.localMemberPlayerSlots,
  })
}

// The client's champ select settings, written whole as the client does when it remembers a champion's skin
export function useSaveChampSelectSettings() {
  return useLcuMutation<ChampSelectSettings>({
    bodyFactory: (settings) => {
      return settings
    },
    invalidateKeys: [champSelectSettingsDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.PUT,
    path: LcuPaths.settings.champSelect,
  })
}

// The friend list's options, written whole as the client does
export function useSaveChatSettings() {
  return useLcuMutation<ChatSettings>({
    bodyFactory: (settings) => {
      return settings
    },
    invalidateKeys: [chatSettingsDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.PUT,
    path: LcuPaths.social.settings,
  })
}

// By Riot ID, or by puuid for someone from Recently Played, as the client sends it
export function useSendFriendRequest() {
  return useLcuMutation<{ gameName: string; tagLine: string } | { puuid: string }>({
    bodyFactory: (target) => {
      return target
    },
    invalidateKeys: [friendRequestsDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.social.friendRequests,
  })
}

// The client's "Add folder"; it gives the new one the highest priority, so it comes first in the list
export function useCreateFriendGroup() {
  return useLcuMutation<{ name: string; priority: number }>({
    bodyFactory: (group) => {
      return group
    },
    invalidateKeys: [friendGroupsDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.social.friendGroups,
  })
}

// Writes of the rune pages on their way, whichever screen sent them
export const perkPageWritesKey = ['perk-page-writes'] as const
export const currentPerkPageWritesKey = [...perkPageWritesKey, 'current'] as const

interface PerkPageWriteOptions {
  isWanted?: () => boolean
  skipsReads?: boolean
}

export function useSavePerkPage({ isWanted, skipsReads }: PerkPageWriteOptions = {}) {
  return useLcuMutation<PerkPage>({
    bodyFactory: (page) => {
      return page
    },
    invalidateKeys: [perksPagesDescriptor.queryKey],
    invalidatesOnError: true,
    isWanted,
    kind: 'variables-to-path',
    method: LcuHttpMethod.PUT,
    mutationKey: perkPageWritesKey,
    networkMode: 'always',
    pathFactory: (page) => {
      return LcuPaths.perks.page(page.id)
    },
    skipsReads,
  })
}

// A page made the current one for a game
export interface PerkPageUse {
  gameId: number | null
  pageId: number
}

// Those of it that failed since the last one the client took: each may have gone through all the same
export function findFailedPerkPageUses(queryClient: QueryClient, use: PerkPageUse) {
  const uses = queryClient.getMutationCache().findAll({ mutationKey: currentPerkPageWritesKey })
  const lastTaken = uses.findLastIndex(({ state }) => {
    return state.status === 'success'
  })

  return uses.slice(lastTaken + 1).filter(({ state }) => {
    return state.status === 'error' && hashKey([state.variables]) === hashKey([use])
  })
}

// The page champ select takes into the game
export function useSetCurrentPerkPage({ isWanted, skipsReads }: PerkPageWriteOptions = {}) {
  return useLcuMutation<PerkPageUse>({
    bodyFactory: ({ pageId }) => {
      return pageId
    },
    invalidateKeys: [perksCurrentPageDescriptor.queryKey, perksPagesDescriptor.queryKey],
    invalidatesOnError: true,
    isWanted,
    kind: 'variables-to-body',
    method: LcuHttpMethod.PUT,
    mutationKey: currentPerkPageWritesKey,
    networkMode: 'always',
    path: LcuPaths.perks.currentPage,
    skipsReads,
    supersedesReads: true,
  })
}

// Arena: the local player takes a slot of the multiteam lobby, swapping with whoever sat there
export function useSetLobbySubteam() {
  return useLcuMutation<{ intraSubteamPosition: number; subteamIndex: number }>({
    bodyFactory: (slot) => {
      return slot
    },
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.PUT,
    path: LcuPaths.lobby.subteamData,
  })
}

// Swift Play's party ready; null takes it back, as the client does
export function useSetQuickplayReady() {
  return useLcuMutation<boolean>({
    bodyFactory: (isReady) => {
      return { isPlayerReady: isReady ? 'true' : null }
    },
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.PUT,
    path: LcuPaths.lobby.quickplayMemberData,
  })
}

export interface CustomBot {
  championId: number
  difficulty: string
  position: string
  team: '100' | '200'
}

// As the client adds one: a fresh uuid keys the bot
export function useAddCustomBot() {
  return useLcuMutation<CustomBot>({
    bodyFactory: ({ championId, difficulty, position, team }) => {
      return { botDifficulty: difficulty, botUuid: crypto.randomUUID(), championId, position, teamId: team }
    },
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.lobby.customBots,
  })
}

// By the bot's id, its uuid and its team, as the client does
export function useRemoveCustomBot() {
  return useLcuMutation<{ id: string; team: CustomBot['team']; uuid: string }>({
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-path',
    method: LcuHttpMethod.DELETE,
    pathFactory: ({ id, team, uuid }) => {
      return `${LcuPaths.lobby.customBots}/${encodeURIComponent(id)}/${encodeURIComponent(uuid)}/${team}`
    },
  })
}

export function useJoinCustomTeam() {
  return useLcuMutation<'TEAM1' | 'TEAM2'>({
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-path',
    method: LcuHttpMethod.POST,
    pathFactory: (team) => {
      return LcuPaths.lobby.customTeam(team)
    },
  })
}

export function useSetCustomPosition() {
  return useLcuMutation<string>({
    bodyFactory: (position) => {
      return { firstPreference: position, secondPreference: 'FILL' }
    },
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.PUT,
    path: LcuPaths.lobby.customPositionPreferences,
  })
}

export function useStartCustomGame() {
  return useLcuMutation({
    invalidateKeys: lobbyInvalidationKeys,
    kind: 'static-body',
    method: LcuHttpMethod.POST,
    path: LcuPaths.lobby.customStartChampSelect,
  })
}

export function useSetPartyType() {
  return useLcuMutation<string>({
    bodyFactory: (partyType) => {
      return partyType
    },
    invalidateKeys: [lobbySessionDescriptor.queryKey],
    kind: 'variables-to-body',
    method: LcuHttpMethod.PUT,
    path: LcuPaths.lobby.partyType,
  })
}
