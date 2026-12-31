import { createEffect, createMemo, createSignal, untrack } from 'solid-js'

import { LcuHttpMethod, type LcuLobbyPositionPreferencesBody, LcuPaths } from '@shoma/protocol-contract'
import { useQueryClient } from '@tanstack/solid-query'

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
import { useMutation, useQueries, useQuery } from '@/core/query'
import { RelayClientState } from '@/core/relay/relay-client'
import { useSharedRelayClient } from '@/core/relay/use-relay-client'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { emptyLobbyQueueStatus, type LobbyRolePreferences, type StickyLobbyState, useStickyLobbyStore } from '../lobby-store'
import { readSelectorFlags } from '../utils/lobby-selectors'
import { type LobbyIdentity, writeToLobby } from '../utils/lobby-write'
import { getQuickPlayAction } from '../utils/quick-play-slots'
import { createLobbyViewModel, type CurrentSummonerPayload, type LobbyViewModelInputs } from '../view-model/lobby-view-model'

import { useInviteToLobby } from './use-invite-to-lobby'
import {
  LobbyActionError,
  type LobbyActions,
  type LobbyGoal,
  parseCurrentSummonerPayload,
  readQueryData,
  readSummonerId,
  useLobbyActionErrors,
  useLobbyGracePeriod,
  type UseLobbyResult,
} from './use-lobby-support'

import type { GameQueue } from '@/core/lcu/parsers/game-queues'
import type { SummonerId as SummonerIdType } from '@/core/types/branded'
import type { TranslationKey } from '@/i18n'

export type { LobbyActions, UseLobbyResult } from './use-lobby-support'

const parsedInvitesDescriptor = { ...invitesDescriptor, parse: parseLobbyInvites }
const parsedSentInvitesDescriptor = { ...sentInvitesDescriptor, parse: parseLobbySentInvites }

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

function assertSameQueue(lobbies: LobbySession[], askedQueueId: number | null): void {
  if (
    lobbies.some(({ queueId }) => {
      return queueId !== askedQueueId
    })
  ) {
    throw new Error('The lobby is for another queue')
  }
}

export function useLobby(): UseLobbyResult {
  // Actions can overlap: one that ends leaves the others on their way
  const [pendingActions, setPendingActions] = createSignal(0)
  const { state: clientState } = useSharedRelayClient()
  const transport = useSharedLCUTransport()
  const isConnected = createMemo(() => {
    return clientState() === RelayClientState.CONNECTED
  })
  const queryClient = useQueryClient()
  const currentSummonerQuery = useQuery(() => {
    return createLcuQueryOptions(currentSummonerDescriptor, transport())
  })
  const lobbyQuery = useQuery(() => {
    return createLcuQueryOptions(lobbySessionDescriptor, transport())
  })
  const gameflowQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowPhaseDescriptor, transport())
  })
  const queueQuery = useQuery(() => {
    return createLcuQueryOptions(queueDescriptor, transport())
  })
  const gameQueuesOptions = createMemo(() => {
    return createLcuQueryOptions(gameQueuesDescriptor, transport())
  })
  const gameQueuesQuery = useQuery(gameQueuesOptions)
  const queueSearchQuery = useQuery(() => {
    return createLcuQueryOptions(queueSearchDescriptor, transport())
  })
  const invitesQuery = useQuery(() => {
    return createLcuQueryOptions(parsedInvitesDescriptor, transport())
  })
  const sentInvitesQuery = useQuery(() => {
    return createLcuQueryOptions(parsedSentInvitesDescriptor, transport())
  })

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
  const setRolePreferencesMutation = useMutation<void, Error, LobbyRolePreferences>(() => {
    return {
      mutationFn: async (preferences: LobbyRolePreferences) => {
        const currentTransport = transport()

        if (!currentTransport) {
          throw new Error('No transport')
        }

        await currentTransport.request(LcuPaths.lobby.localMemberPositionPreferences, LcuHttpMethod.PUT, {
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
    }
  })

  let isPromoting = false
  let isKicking = false
  let isChangingRole = false
  let isSettingPartyType = false

  const ddragonVersion = useLatestDdragonVersion()
  const lobbyData = createMemo(() => {
    return readQueryData(lobbyQuery) ?? null
  })
  const gameflowPhase = createMemo(() => {
    return readQueryData(gameflowQuery) ?? null
  })
  const queueStatus = createMemo(() => {
    return readQueryData(queueQuery) ?? emptyLobbyQueueStatus
  })
  const partyId = createMemo(() => {
    return lobbyData()?.partyId ?? null
  })
  const isReady = createMemo(() => {
    return (
      lobbyData()?.members.some((member) => {
        return member.isLocalMember && member.isQuickPlayReady
      }) ?? false
    )
  })
  const actionErrors = useLobbyActionErrors(
    () => {
      return `${partyId()}:${lobbyData()?.queueId}`
    },
    () => {
      return {
        isReady: isReady(),
        isSearching: queueStatus().isSearching,
      }
    },
  )
  const isLobbyGracePeriodActive = useLobbyGracePeriod(() => {
    return queueStatus().isSearching
  })
  const lobbyMembers = createMemo(() => {
    return lobbyData()?.members ?? null
  })
  // Derive the sticky lobby snapshot synchronously so readers never see a one-flush tear behind an effect write
  const effectiveSticky = createMemo<StickyLobbyState>((previous) => {
    const base = previous ?? useStickyLobbyStore.getState()
    const phase = gameflowPhase()

    if (phase === 'None' || phase === 'ChampSelect' || phase === 'InProgress') {
      if (base.stickyMembers.length === 0 && base.lobbyCreationTime === null && base.stickyMode === 'normal-draft') {
        return base
      }

      return {
        lobbyCreationTime: null,
        stickyMembers: [],
        stickyMode: 'normal-draft',
      }
    }

    const members = lobbyMembers()
    const liveMode = lobbyData()?.mode
    const hasActiveLobby = Boolean(members?.length) || queueStatus().isSearching || isLobbyGracePeriodActive()
    const nextLobbyCreationTime = hasActiveLobby ? (base.lobbyCreationTime ?? Date.now()) : null
    const nextStickyMembers = members?.length ? members : base.stickyMembers
    const nextStickyMode = members?.length && liveMode ? liveMode : base.stickyMode

    if (
      nextLobbyCreationTime === base.lobbyCreationTime &&
      nextStickyMembers === base.stickyMembers &&
      nextStickyMode === base.stickyMode
    ) {
      return base
    }

    return {
      lobbyCreationTime: nextLobbyCreationTime,
      stickyMembers: nextStickyMembers,
      stickyMode: nextStickyMode,
    }
  })
  const lookupMembers = createMemo(() => {
    return lobbyMembers() ?? effectiveSticky().stickyMembers
  })
  const summonerIds = createMemo(() => {
    return [
      ...new Set(
        lookupMembers().map((member) => {
          return member.summonerId
        }),
      ),
    ].toSorted((left, right) => {
      return left - right
    })
  })
  const summonersQuery = useQuery(() => {
    const currentIds = summonerIds()

    return {
      enabled: Boolean(transport() && isConnected() && currentIds.length > 0),
      queryFn: async () => {
        const currentTransport = untrack(transport)
        const ids = untrack(summonerIds)

        if (!currentTransport) {
          throw new Error('No transport')
        }

        const entries = await Promise.all(
          ids.map(async (summonerId): Promise<[SummonerIdType, CurrentSummonerPayload | null]> => {
            try {
              const result = await currentTransport.request(LcuPaths.summoner.summoner(summonerId))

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
      queryKey: ['lcu', 'lobby', 'summoners', currentIds] as const,
      staleTime: Infinity,
    }
  })
  const profileIconIds = createMemo(() => {
    const summoners = readQueryData(summonersQuery)

    return [
      ...new Set(
        lookupMembers().flatMap((member) => {
          const summoner = summoners?.[member.summonerId] ?? null
          const profileIconId = member.profileIconId ?? summoner?.profileIconId ?? null

          return profileIconId === null || profileIconId < 0 ? [] : [profileIconId]
        }),
      ),
    ].toSorted((left, right) => {
      return left - right
    })
  })
  const profileIconQueries = useQueries(() => {
    const version = ddragonVersion.isSuccess ? (ddragonVersion.data ?? '') : ''

    return {
      queries: profileIconIds().map((iconId) => {
        return {
          ...profileIconQueryOptions(version, iconId),
          enabled: ddragonVersion.isSuccess,
        }
      }),
    }
  })
  const iconUrls = createMemo(() => {
    const nextIconUrls: Record<number, string | null> = {}

    profileIconIds().forEach((iconId, index) => {
      const query = profileIconQueries[index]

      nextIconUrls[iconId] = query ? (readQueryData(query) ?? null) : null
    })

    return nextIconUrls
  })

  // External persistence sync: mirror derived sticky lobby state into sessionStorage-backed store
  createEffect(effectiveSticky, (next) => {
    const current = useStickyLobbyStore.getState()

    if (
      current.lobbyCreationTime === next.lobbyCreationTime &&
      current.stickyMembers === next.stickyMembers &&
      current.stickyMode === next.stickyMode
    ) {
      return
    }

    if (next.stickyMembers.length === 0 && next.lobbyCreationTime === null && next.stickyMode === 'normal-draft') {
      current.clearStickyLobby()

      return
    }

    current.syncStickyLobby(next)
  })

  const lobbyInputs = createMemo(() => {
    return readLobbyInputs(lobbyData(), readQueryData(gameQueuesQuery) ?? [])
  })

  const viewModelInputs = createMemo<LobbyViewModelInputs>(() => {
    const sticky = effectiveSticky()

    return {
      ...lobbyInputs(),
      currentSummoner: parseCurrentSummonerPayload(readQueryData(currentSummonerQuery)),
      dodgePenalty: readDodgePenalty(readQueryData(queueSearchQuery) ?? null),
      gameflowPhase: gameflowPhase(),
      iconUrls: iconUrls(),
      invites: readQueryData(invitesQuery) ?? null,
      isConnected: isConnected(),
      isLobbyGracePeriodActive: isLobbyGracePeriodActive(),
      lobbyCreationTime: sticky.lobbyCreationTime,
      queueStatus: queueStatus(),
      sentInvites: readQueryData(sentInvitesQuery) ?? null,
      stickyMembers: sticky.stickyMembers,
      stickyMode: sticky.stickyMode,
      summonersById: readQueryData(summonersQuery) ?? {},
    }
  })
  const viewModel = createMemo(() => {
    return createLobbyViewModel(viewModelInputs())
  })

  async function sendAction(errorKey: TranslationKey, action: () => Promise<unknown>, goal: LobbyGoal = {}): Promise<boolean> {
    if (!transport() || !isConnected()) {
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

  function writeToSameLobby(write: (lobbies: LobbySession[]) => Promise<unknown>): Promise<void> {
    return writeToLobby({ asked: untrack(lobbyData), queryClient, transport: untrack(transport) }, write)
  }

  // The leader's ready takes a while: whether they may still find the match, by all the client has said
  function assertCanSearch(lobbies: LobbySession[], search: LiveLcu<QueueSearchState>, askedQueueId: number | null): void {
    assertSameQueue(lobbies, askedQueueId)

    // One that started meanwhile, even if it's over: someone called it off
    const hasSearched = search.said.some((state) => {
      return isSearchState(state?.searchState)
    })
    const dodgePenalty = Math.max(...search.said.map(readDodgePenalty))
    const baseInputs = untrack(viewModelInputs)
    const queuesKey = untrack(gameQueuesOptions).queryKey
    const canSearch = lobbies.every((lobby) => {
      const current = createLobbyViewModel({
        ...baseInputs,
        ...readLobbyInputs(lobby, queryClient.getQueryData(queuesKey) ?? []),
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
    const asked = lobbyData()
    const currentTransport = transport()
    const search = watchLcu(queueSearchDescriptor, currentTransport)

    try {
      try {
        await readyMutation.mutate(true)
      } catch {
        throw new LobbyActionError('lobby.errors.readyFailed')
      }

      await search.refresh()

      await writeToLobby({ asked, queryClient, transport: currentTransport }, async (lobbies) => {
        assertCanSearch(lobbies, search, asked?.queueId ?? null)
        await joinQueueMutation.mutate()
      })
    } finally {
      search.stop()
    }
  }

  async function handlePromote(summonerId: SummonerIdType) {
    if (isPromoting) {
      return Promise.resolve()
    }

    isPromoting = true

    try {
      return await promotePlayerMutation.mutate(summonerId)
    } finally {
      isPromoting = false
    }
  }

  async function handleKick(summonerId: SummonerIdType) {
    if (isKicking) {
      return Promise.resolve()
    }

    isKicking = true

    try {
      return await kickPlayerMutation.mutate(summonerId)
    } finally {
      isKicking = false
    }
  }

  async function handleChangeRole(body: LcuLobbyPositionPreferencesBody) {
    if (isChangingRole) {
      return Promise.resolve()
    }

    isChangingRole = true

    try {
      return await changeRoleMutation.mutate(body)
    } finally {
      isChangingRole = false
    }
  }

  async function handleSetPartyType(nextPartyType: string) {
    if (isSettingPartyType) {
      return Promise.resolve()
    }

    isSettingPartyType = true

    try {
      return await setPartyTypeMutation.mutate(nextPartyType)
    } finally {
      isSettingPartyType = false
    }
  }

  // A stale read can repeat the original IDs after a party change. Only uninterrupted membership keeps the same identity.
  const membership = createMemo<LobbyIdentity | null>((previous) => {
    const current = lobbyData()

    if (!current) {
      return null
    }

    if (previous && previous.partyId === current.partyId && previous.localSummonerId === current.localSummonerId) {
      return previous
    }

    return { localSummonerId: current.localSummonerId, partyId: current.partyId }
  })
  const queue = createMemo<{ id: number | null }>((previous) => {
    const id = lobbyData()?.queueId ?? null

    return previous?.id === id ? previous : { id }
  })
  const actions = createMemo<LobbyActions>(() => {
    const initialLobby = membership()
    const initialQueue = queue()

    function isSameParty() {
      return initialLobby !== null && untrack(membership) === initialLobby
    }

    return {
      cancelReady: () => {
        if (!isSameParty() || queue() !== initialQueue) {
          return Promise.resolve(false)
        }

        return sendAction(
          'lobby.errors.cancelReadyFailed',
          () => {
            return writeToLobby({ asked: initialLobby, queryClient, transport: transport() }, async (lobbies) => {
              assertSameQueue(lobbies, initialQueue.id)
              await readyMutation.mutate(false)
            })
          },
          { isReady: false },
        )
      },
      changeRole: async (slot, role) => {
        const currentRoles = viewModel().rolePreferences

        await sendAction('lobby.errors.changeRoleFailed', () => {
          return handleChangeRole({
            firstPreference: slot === 'first' ? role : currentRoles.first,
            secondPreference: slot === 'second' ? role : currentRoles.second,
          })
        })
      },
      deleteLobby: () => {
        return sendAction('lobby.errors.deleteLobbyFailed', () => {
          return writeToSameLobby(() => {
            return deleteLobbyMutation.mutate()
          })
        })
      },
      invitePlayer: async (summonerName) => {
        if (!isSameParty()) {
          return
        }

        const normalizedName = summonerName.trim()

        if (!normalizedName) {
          actionErrors.report('lobby.errors.enterSummonerName')

          return
        }

        if (!viewModel().canInvite) {
          actionErrors.report('lobby.errors.noInvitePermission')

          return
        }

        await sendAction('lobby.errors.invitePlayerFailed', async () => {
          const currentTransport = transport()

          if (!currentTransport) {
            throw new Error('No transport')
          }

          const lookup = await currentTransport.request(LcuPaths.summoner.summonersByName(normalizedName))
          const summonerId = readSummonerId(lookup?.content)

          if (lookup?.status !== 200 || summonerId === null) {
            throw new LobbyActionError('lobby.errors.summonerNotFound')
          }

          await inviteMutation.mutate({ isCurrent: isSameParty, lobby: initialLobby, summonerId })
        })
      },
      invitePlayersById: async (inviteeIds) => {
        await sendAction('lobby.errors.invitePlayerFailed', async () => {
          for (const inviteeId of inviteeIds) {
            if (!isSameParty()) {
              return
            }

            // One at a time: each checks who the client has by then
            await inviteMutation.mutate({ isCurrent: isSameParty, lobby: initialLobby, summonerId: inviteeId })
          }
        })
      },
      joinQueue: () => {
        return sendAction(
          'lobby.errors.joinQueueFailed',
          () => {
            return joinQueueMutation.mutate()
          },
          { isSearching: true },
        )
      },
      kickPlayer: (member) => {
        return !viewModel().isOwner
          ? (actionErrors.report('lobby.errors.onlyOwnerCanKick'), Promise.resolve(false))
          : sendAction('lobby.errors.kickPlayerFailed', () => {
              return handleKick(member.summonerId)
            })
      },
      leaveQueue: () => {
        return sendAction(
          'lobby.errors.leaveQueueFailed',
          () => {
            return leaveQueueMutation.mutate()
          },
          { isSearching: false },
        )
      },
      promotePlayer: (member) => {
        return !viewModel().isOwner
          ? (actionErrors.report('lobby.errors.onlyOwnerCanPromote'), Promise.resolve(false))
          : sendAction('lobby.errors.promotePlayerFailed', () => {
              return handlePromote(member.summonerId)
            })
      },
      ready: () => {
        if (!viewModel().isOwner) {
          return sendAction(
            'lobby.errors.readyFailed',
            () => {
              return readyMutation.mutate(true)
            },
            { isReady: true },
          )
        }

        return sendAction('lobby.errors.joinQueueFailed', readyAndSearch, { isSearching: true })
      },
      setInvitePrivilege: async (member, allowed) => {
        // As in the client, only the owner's tap does anything
        if (!viewModel().isOwner) {
          return
        }

        await sendAction('lobby.errors.invitePrivilegeFailed', () => {
          return setInvitePrivilegeMutation.mutate({ allowed, summonerId: member.summonerId })
        })
      },
      setPartyType: async (nextPartyType) => {
        await sendAction('lobby.errors.setPartyTypeFailed', () => {
          return handleSetPartyType(nextPartyType)
        })
      },
      setRolePreferences: async (preferences) => {
        await sendAction('lobby.errors.changeRoleFailed', () => {
          return setRolePreferencesMutation.mutate(preferences)
        })
      },
    }
  })

  return {
    get actionError() {
      return actionErrors.errorKey
    },
    get actions() {
      return actions()
    },
    get isActionPending() {
      return pendingActions() > 0
    },
    get isConnected() {
      return isConnected()
    },
    get isLoading() {
      return (
        lobbyQuery.isLoading ||
        queueQuery.isLoading ||
        queueSearchQuery.isLoading ||
        invitesQuery.isLoading ||
        sentInvitesQuery.isLoading
      )
    },
    get isLobbyFetching() {
      return lobbyQuery.isFetching
    },
    get isLobbyLoading() {
      return lobbyQuery.isLoading
    },
    get isSettingPartyType() {
      return setPartyTypeMutation.isPending
    },
    get viewModel() {
      return viewModel()
    },
  }
}
