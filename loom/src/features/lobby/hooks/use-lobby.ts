import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { LcuHttpMethod, type LcuLobbyPositionPreferencesBody, LcuPaths } from '@shoma/protocol-contract'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'

import { profileIconQueryOptions, useLatestDdragonVersion } from '@/core/http/ddragon'
import {
  useCancelQueue,
  useChangeRole,
  useDeleteLobby,
  useJoinQueue,
  useKickPlayer,
  usePromotePlayer,
  useSetInvitePrivilege,
  useSetPartyType,
  useSetQuickplayReady,
} from '@/core/lcu/lcu-mutations'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { isSearchState, parseLobbyInvites, parseLobbySentInvites } from '@/core/lcu/parsers/lobby'
import { type QueueSearchState, readDodgePenalty } from '@/core/lcu/parsers/queue'
import {
  createLcuQueryOptions,
  currentSummonerDescriptor,
  gameflowPhaseDescriptor,
  gameQueuesDescriptor,
  invitesDescriptor,
  type LiveLcu,
  type LobbySession,
  lobbySessionDescriptor,
  queueDescriptor,
  queueSearchDescriptor,
  sentInvitesDescriptor,
  watchLcu,
} from '@/core/lcu/queries'
import { RelayClientState } from '@/core/relay/relay-client'
import { useSharedRelayClient } from '@/core/relay/use-relay-client'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { emptyLobbyQueueStatus, type LobbyRolePreferences, useStickyLobbyStore } from '../lobby-store'
import { readSelectorFlags } from '../utils/lobby-selectors'
import { writeToLobby } from '../utils/lobby-write'
import { getQuickPlayAction } from '../utils/quick-play-slots'
import { createLobbyViewModel, type CurrentSummonerPayload, type LobbyViewModelInputs } from '../view-model/lobby-view-model'

import { useInviteToLobby } from './use-invite-to-lobby'
import {
  LobbyActionError,
  type LobbyGoal,
  parseCurrentSummonerPayload,
  readSummonerId,
  useLobbyActionErrors,
  useLobbyGracePeriod,
  type UseLobbyResult,
} from './use-lobby-support'

import type { GameQueue } from '@/core/lcu/parsers/game-queues'
import type { SummonerId as SummonerIdType } from '@/core/types/branded'

export type { LobbyActions, UseLobbyResult } from './use-lobby-support'

// What the view model takes from the lobby, and from its queue where the lobby doesn't say
function readLobbyInputs(lobby: LobbySession | null, queues: GameQueue[]) {
  return {
    canStartActivity: lobby?.canStartActivity ?? true,
    custom: lobby?.custom ?? null,
    liveLobbyMode: lobby?.mode ?? null,
    liveLobbyQueueId: lobby?.queueId ?? null,
    lobbyMembers: lobby?.members ?? null,
    partyType: lobby?.partyType ?? null,
    restrictions: lobby?.restrictions ?? [],
    ...readSelectorFlags(lobby, queues),
  }
}

export function useLobby(): UseLobbyResult {
  // Actions can overlap: one that ends leaves the others on their way
  const [pendingActions, setPendingActions] = useState(0)
  const { state: clientState } = useSharedRelayClient()
  const transport = useSharedLCUTransport()
  const isConnected = clientState === RelayClientState.CONNECTED
  const queryClient = useQueryClient()
  const currentSummonerQuery = useQuery(createLcuQueryOptions(currentSummonerDescriptor, transport))
  const parsedInvitesDescriptor = useMemo(() => {
    return { ...invitesDescriptor, parse: parseLobbyInvites }
  }, [])
  const parsedSentInvitesDescriptor = useMemo(() => {
    return { ...sentInvitesDescriptor, parse: parseLobbySentInvites }
  }, [])
  const lobbyQuery = useQuery(createLcuQueryOptions(lobbySessionDescriptor, transport))
  const gameflowQuery = useQuery(createLcuQueryOptions(gameflowPhaseDescriptor, transport))
  const queueQuery = useQuery(createLcuQueryOptions(queueDescriptor, transport))
  const gameQueuesOptions = createLcuQueryOptions(gameQueuesDescriptor, transport)
  const gameQueuesQuery = useQuery(gameQueuesOptions)
  const queueSearchQuery = useQuery(createLcuQueryOptions(queueSearchDescriptor, transport))
  const invitesQuery = useQuery(createLcuQueryOptions(parsedInvitesDescriptor, transport))
  const sentInvitesQuery = useQuery(createLcuQueryOptions(parsedSentInvitesDescriptor, transport))

  useLcuObserverSync(lobbySessionDescriptor, transport)
  useLcuObserverSync(gameflowPhaseDescriptor, transport)
  useLcuObserverSync(queueDescriptor, transport)
  useLcuObserverSync(queueSearchDescriptor, transport)
  useLcuObserverSync(parsedInvitesDescriptor, transport)
  useLcuObserverSync(parsedSentInvitesDescriptor, transport)
  useLcuObserverSync(currentSummonerDescriptor, transport)

  const joinQueueMutation = useJoinQueue()
  const leaveQueueMutation = useCancelQueue()
  const inviteMutation = useInviteToLobby()
  const readyMutation = useSetQuickplayReady()
  const promotePlayerMutation = usePromotePlayer()
  const kickPlayerMutation = useKickPlayer()
  const setInvitePrivilegeMutation = useSetInvitePrivilege()
  const changeRoleMutation = useChangeRole()
  const setPartyTypeMutation = useSetPartyType()
  const deleteLobbyMutation = useDeleteLobby()
  const setRolePreferencesMutation = useMutation({
    mutationFn: async (preferences: LobbyRolePreferences) => {
      if (!transport) {
        throw new Error('No transport')
      }

      await transport.request(LcuPaths.lobby.localMemberPositionPreferences, LcuHttpMethod.PUT, {
        fifthPreference: preferences.fifth,
        firstPreference: preferences.first,
        fourthPreference: preferences.fourth,
        secondPreference: preferences.second,
        thirdPreference: preferences.third,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['lcu', 'lobby'] })
    },
  })
  const isPromotingRef = useRef(false)
  const isKickingRef = useRef(false)
  const isChangingRoleRef = useRef(false)
  const isSettingPartyTypeRef = useRef(false)
  const ddragonVersion = useLatestDdragonVersion()
  const gameflowPhase = gameflowQuery.data ?? null
  const queueStatus = queueQuery.data ?? emptyLobbyQueueStatus
  const partyId = lobbyQuery.data?.partyId ?? null
  const isReady =
    lobbyQuery.data?.members.some((member) => {
      return member.isLocalMember && member.isQuickPlayReady
    }) ?? false
  const actionErrors = useLobbyActionErrors(`${partyId}:${lobbyQuery.data?.queueId}`, {
    isReady,
    isSearching: queueStatus.isSearching,
  })
  const isLobbyGracePeriodActive = useLobbyGracePeriod(queueStatus.isSearching)
  const lobbyMembers = lobbyQuery.data?.members ?? null
  const stickyMembers = useStickyLobbyStore((state) => {
    return state.stickyMembers
  })
  const stickyMode = useStickyLobbyStore((state) => {
    return state.stickyMode
  })
  const lobbyCreationTime = useStickyLobbyStore((state) => {
    return state.lobbyCreationTime
  })
  const syncStickyLobby = useStickyLobbyStore((state) => {
    return state.syncStickyLobby
  })
  const clearStickyLobby = useStickyLobbyStore((state) => {
    return state.clearStickyLobby
  })
  const lookupMembers = lobbyMembers ?? stickyMembers
  const summonerIds = useMemo(() => {
    return [
      ...new Set(
        lookupMembers.map((member) => {
          return member.summonerId
        }),
      ),
    ].toSorted((left, right) => {
      return left - right
    })
  }, [lookupMembers])
  const summonersQuery = useQuery({
    enabled: Boolean(transport && isConnected && summonerIds.length > 0),
    queryFn: async () => {
      if (!transport) {
        throw new Error('No transport')
      }

      const entries = await Promise.all(
        summonerIds.map(async (summonerId): Promise<[SummonerIdType, CurrentSummonerPayload | null]> => {
          try {
            const result = await transport.request(LcuPaths.summoner.summoner(summonerId))

            return [summonerId, parseCurrentSummonerPayload(result?.content)]
          } catch {
            return [summonerId, null]
          }
        }),
      )

      return Object.fromEntries(
        entries.filter((entry): entry is [SummonerIdType, CurrentSummonerPayload] => {
          return entry[1] !== null
        }),
      )
    },
    queryKey: ['lcu', 'lobby', 'summoners', summonerIds] as const,
    staleTime: Infinity,
  })
  const profileIconIds = useMemo(() => {
    return [
      ...new Set(
        lookupMembers.flatMap((member) => {
          const summoner = summonersQuery.data?.[member.summonerId] ?? null
          const profileIconId = member.profileIconId ?? summoner?.profileIconId ?? null

          return profileIconId === null || profileIconId < 0 ? [] : [profileIconId]
        }),
      ),
    ].toSorted((left, right) => {
      return left - right
    })
  }, [lookupMembers, summonersQuery.data])
  const profileIconQueries = useQueries({
    queries: profileIconIds.map((iconId) => {
      return {
        ...profileIconQueryOptions(ddragonVersion.data ?? '', iconId),
        enabled: ddragonVersion.isSuccess,
      }
    }),
  })
  const iconUrls = useMemo(() => {
    const nextIconUrls: Record<number, string | null> = {}

    profileIconIds.forEach((iconId, index) => {
      nextIconUrls[iconId] = profileIconQueries[index]?.data ?? null
    })

    return nextIconUrls
  }, [profileIconIds, profileIconQueries])

  useEffect(() => {
    if (gameflowPhase === 'None' || gameflowPhase === 'ChampSelect' || gameflowPhase === 'InProgress') {
      if (stickyMembers.length > 0 || lobbyCreationTime !== null || stickyMode !== 'normal-draft') {
        clearStickyLobby()
      }

      return
    }

    const hasActiveLobby = Boolean(lobbyMembers?.length) || queueStatus.isSearching || isLobbyGracePeriodActive
    const nextLobbyCreationTime = hasActiveLobby ? (lobbyCreationTime ?? Date.now()) : null
    const nextStickyMembers = lobbyMembers?.length ? lobbyMembers : stickyMembers
    const nextStickyMode = lobbyMembers?.length && lobbyQuery.data?.mode ? lobbyQuery.data.mode : stickyMode

    if (nextLobbyCreationTime !== lobbyCreationTime || nextStickyMembers !== stickyMembers || nextStickyMode !== stickyMode) {
      syncStickyLobby({
        lobbyCreationTime: nextLobbyCreationTime,
        stickyMembers: nextStickyMembers,
        stickyMode: nextStickyMode,
      })
    }
  }, [
    clearStickyLobby,
    gameflowPhase,
    isLobbyGracePeriodActive,
    lobbyCreationTime,
    lobbyMembers,
    lobbyQuery.data?.mode,
    queueStatus.isSearching,
    stickyMembers,
    stickyMode,
    syncStickyLobby,
  ])

  const lobbyInputs = useMemo(() => {
    return readLobbyInputs(lobbyQuery.data ?? null, gameQueuesQuery.data ?? [])
  }, [gameQueuesQuery.data, lobbyQuery.data])

  const viewModelInputs = useMemo<LobbyViewModelInputs>(() => {
    return {
      ...lobbyInputs,
      currentSummoner: parseCurrentSummonerPayload(currentSummonerQuery.data),
      dodgePenalty: readDodgePenalty(queueSearchQuery.data ?? null),
      gameflowPhase,
      iconUrls,
      invites: invitesQuery.data ?? null,
      isConnected,
      isLobbyGracePeriodActive,
      lobbyCreationTime,
      queueStatus,
      sentInvites: sentInvitesQuery.data ?? null,
      stickyMembers,
      stickyMode,
      summonersById: summonersQuery.data ?? {},
    }
  }, [
    currentSummonerQuery.data,
    gameflowPhase,
    iconUrls,
    invitesQuery.data,
    isConnected,
    isLobbyGracePeriodActive,
    lobbyCreationTime,
    lobbyInputs,
    queueSearchQuery.data,
    queueStatus,
    sentInvitesQuery.data,
    stickyMembers,
    stickyMode,
    summonersQuery.data,
  ])
  const viewModel = useMemo(() => {
    return createLobbyViewModel(viewModelInputs)
  }, [viewModelInputs])

  async function sendAction(errorKey: string, action: () => Promise<unknown>, goal: LobbyGoal = {}): Promise<boolean> {
    if (!transport || !isConnected) {
      actionErrors.report('lobby.errors.clientNotConnected')

      return false
    }

    const id = actionErrors.ask(goal)

    setPendingActions((count) => {
      return count + 1
    })

    try {
      await action()
      actionErrors.done(id)

      return true
    } catch (error) {
      actionErrors.fail(id, error instanceof LobbyActionError ? error.errorKey : errorKey)

      return false
    } finally {
      setPendingActions((count) => {
        return count - 1
      })
    }
  }

  const asked = lobbyQuery.data ?? null

  function writeToSameLobby(write: (lobbies: LobbySession[]) => Promise<unknown>): Promise<void> {
    return writeToLobby({ asked, queryClient, transport }, write)
  }

  function assertSameQueue(lobbies: LobbySession[]): void {
    if (
      lobbies.some(({ queueId }) => {
        return queueId !== asked?.queueId
      })
    ) {
      throw new Error('The lobby is for another queue')
    }
  }

  // The leader's ready takes a while: whether they may still find the match, by all the client has said
  function assertCanSearch(lobbies: LobbySession[], search: LiveLcu<QueueSearchState>): void {
    assertSameQueue(lobbies)

    // One that started meanwhile, even if it's over: someone called it off
    const hasSearched = search.said.some((state) => {
      return isSearchState(state?.searchState)
    })
    const dodgePenalty = Math.max(...search.said.map(readDodgePenalty))
    const canSearch = lobbies.every((lobby) => {
      const current = createLobbyViewModel({
        ...viewModelInputs,
        ...readLobbyInputs(lobby, queryClient.getQueryData(gameQueuesOptions.queryKey) ?? []),
        dodgePenalty,
        stickyMembers: [],
      })

      return current.isQuickPlay && current.canJoinQueue && !getQuickPlayAction(current.members).disabled
    })

    if (hasSearched || !canSearch) {
      throw new Error('The party can no longer search')
    }
  }

  async function readyAndSearch(): Promise<void> {
    const search = watchLcu(queueSearchDescriptor, transport)

    try {
      try {
        await readyMutation.mutateAsync(true)
      } catch {
        throw new LobbyActionError('lobby.errors.readyFailed')
      }

      await search.refresh()

      await writeToSameLobby(async (lobbies) => {
        assertCanSearch(lobbies, search)
        await joinQueueMutation.mutateAsync()
      })
    } finally {
      search.stop()
    }
  }

  const handlePromote = useCallback(
    async (summonerId: SummonerIdType) => {
      if (isPromotingRef.current) {
        return Promise.resolve()
      }

      isPromotingRef.current = true

      try {
        return await promotePlayerMutation.mutateAsync(summonerId)
      } finally {
        isPromotingRef.current = false
      }
    },
    [promotePlayerMutation],
  )
  const handleKick = useCallback(
    async (summonerId: SummonerIdType) => {
      if (isKickingRef.current) {
        return Promise.resolve()
      }

      isKickingRef.current = true

      try {
        return await kickPlayerMutation.mutateAsync(summonerId)
      } finally {
        isKickingRef.current = false
      }
    },
    [kickPlayerMutation],
  )
  const handleChangeRole = useCallback(
    async (body: LcuLobbyPositionPreferencesBody) => {
      if (isChangingRoleRef.current) {
        return Promise.resolve()
      }

      isChangingRoleRef.current = true

      try {
        return await changeRoleMutation.mutateAsync(body)
      } finally {
        isChangingRoleRef.current = false
      }
    },
    [changeRoleMutation],
  )
  const handleSetPartyType = useCallback(
    async (nextPartyType: string) => {
      if (isSettingPartyTypeRef.current) {
        return Promise.resolve()
      }

      isSettingPartyTypeRef.current = true

      try {
        return await setPartyTypeMutation.mutateAsync(nextPartyType)
      } finally {
        isSettingPartyTypeRef.current = false
      }
    },
    [setPartyTypeMutation],
  )

  return {
    actionError: actionErrors.errorKey,
    actions: {
      cancelReady: () => {
        return sendAction(
          'lobby.errors.cancelReadyFailed',
          () => {
            return writeToSameLobby(async (lobbies) => {
              assertSameQueue(lobbies)
              await readyMutation.mutateAsync(false)
            })
          },
          { isReady: false },
        )
      },
      changeRole: async (slot, role) => {
        await sendAction('lobby.errors.changeRoleFailed', () => {
          return handleChangeRole({
            firstPreference: slot === 'first' ? role : viewModel.rolePreferences.first,
            secondPreference: slot === 'second' ? role : viewModel.rolePreferences.second,
          })
        })
      },
      deleteLobby: () => {
        return sendAction('lobby.errors.deleteLobbyFailed', () => {
          return writeToSameLobby(() => {
            return deleteLobbyMutation.mutateAsync()
          })
        })
      },
      invitePlayer: async (summonerName) => {
        const normalizedName = summonerName.trim()

        if (!normalizedName) {
          actionErrors.report('lobby.errors.enterSummonerName')

          return
        }

        if (!viewModel.canInvite) {
          actionErrors.report('lobby.errors.noInvitePermission')

          return
        }

        await sendAction('lobby.errors.invitePlayerFailed', async () => {
          if (!transport) {
            throw new Error('No transport')
          }

          const lookup = await transport.request(LcuPaths.summoner.summonersByName(normalizedName))
          const summonerId = readSummonerId(lookup?.content)

          if (lookup?.status !== 200 || summonerId === null) {
            throw new LobbyActionError('lobby.errors.summonerNotFound')
          }

          await inviteMutation.mutateAsync({ lobby: asked, summonerId })
        })
      },
      invitePlayersById: async (inviteeIds) => {
        await sendAction('lobby.errors.invitePlayerFailed', async () => {
          for (const inviteeId of inviteeIds) {
            // One at a time: each checks who the client has by then
            await inviteMutation.mutateAsync({ lobby: asked, summonerId: inviteeId })
          }
        })
      },
      joinQueue: () => {
        return sendAction(
          'lobby.errors.joinQueueFailed',
          () => {
            return joinQueueMutation.mutateAsync()
          },
          { isSearching: true },
        )
      },
      kickPlayer: (member) => {
        return !viewModel.isOwner
          ? (actionErrors.report('lobby.errors.onlyOwnerCanKick'), Promise.resolve(false))
          : sendAction('lobby.errors.kickPlayerFailed', () => {
              return handleKick(member.summonerId)
            })
      },
      leaveQueue: () => {
        return sendAction(
          'lobby.errors.leaveQueueFailed',
          () => {
            return leaveQueueMutation.mutateAsync()
          },
          { isSearching: false },
        )
      },
      promotePlayer: (member) => {
        return !viewModel.isOwner
          ? (actionErrors.report('lobby.errors.onlyOwnerCanPromote'), Promise.resolve(false))
          : sendAction('lobby.errors.promotePlayerFailed', () => {
              return handlePromote(member.summonerId)
            })
      },
      ready: () => {
        if (!viewModel.isOwner) {
          return sendAction(
            'lobby.errors.readyFailed',
            () => {
              return readyMutation.mutateAsync(true)
            },
            { isReady: true },
          )
        }

        return sendAction('lobby.errors.joinQueueFailed', readyAndSearch, { isSearching: true })
      },
      setInvitePrivilege: async (member, allowed) => {
        // As in the client, only the owner's tap does anything
        if (!viewModel.isOwner) {
          return
        }

        await sendAction('lobby.errors.invitePrivilegeFailed', () => {
          return setInvitePrivilegeMutation.mutateAsync({ allowed, summonerId: member.summonerId })
        })
      },
      setPartyType: async (nextPartyType) => {
        await sendAction('lobby.errors.setPartyTypeFailed', () => {
          return handleSetPartyType(nextPartyType)
        })
      },
      setRolePreferences: async (preferences) => {
        await sendAction('lobby.errors.changeRoleFailed', () => {
          return setRolePreferencesMutation.mutateAsync(preferences)
        })
      },
    },
    isActionPending: pendingActions > 0,
    isConnected,
    isLoading:
      lobbyQuery.isLoading ||
      queueQuery.isLoading ||
      queueSearchQuery.isLoading ||
      invitesQuery.isLoading ||
      sentInvitesQuery.isLoading,
    isLobbyFetching: lobbyQuery.isFetching,
    isLobbyLoading: lobbyQuery.isLoading,
    isSettingPartyType: setPartyTypeMutation.isPending,
    viewModel,
  }
}
