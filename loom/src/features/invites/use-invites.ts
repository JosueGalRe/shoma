import { createMemo } from 'solid-js'

import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'
import { onlineManager, useQueryClient } from '@tanstack/solid-query'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, gameflowPhaseDescriptor, invitesDescriptor, watchLcu } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useRelayStore } from '@/core/state/relay-store'

import type { UseInvitesResult } from './invites-types'
import type { Invite } from '@/core/lcu/parsers/invites'
import type { InvitationId } from '@/core/types/branded'

export type { UseInvitesResult } from './invites-types'

// The lobby also observes this path, but parses it into a different shape.
const pendingInvites = {
  ...invitesDescriptor,
  isUpdatesOnly: true,
  queryKey: [...invitesDescriptor.queryKey, 'pending'],
  staleTime: 0,
  supersedesReads: true,
}

const outsideMatch = new Set(['None', 'Lobby', 'Matchmaking', 'ReadyCheck', 'WaitingForStats', 'PreEndOfGame', 'EndOfGame'])

function canReceive(phase: string | null | undefined): boolean {
  return outsideMatch.has(phase ?? '')
}

export function useInvites(): UseInvitesResult {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const relay = useRelayStore()
  // The layout observes the raw phase even while navigation waits for the champ select session.
  const phase = useQuery(() => {
    return createLcuQueryOptions(gameflowPhaseDescriptor, transport())
  })
  const available = createMemo(() => {
    const activeTransport = transport()

    return relay.status === 'connected' && !phase.isFetching && phase.isSuccess && canReceive(phase.data)
      ? activeTransport
      : null
  })
  const invitesQuery = useQuery(() => {
    return createLcuQueryOptions(pendingInvites, available())
  })
  let answering = false

  useLcuObserverSync(pendingInvites, available)

  async function answer(id: InvitationId, path: string): Promise<boolean | 'cancelled'> {
    const activeTransport = available()

    function includesInvite(list: Invite[] | null | undefined) {
      return (
        list?.some((invite) => {
          return invite.id === id
        }) === true
      )
    }

    function current() {
      return (
        onlineManager.isOnline() &&
        useRelayStore.getState().status === 'connected' &&
        canReceive(queryClient.getQueryData(gameflowPhaseDescriptor.queryKey)) &&
        includesInvite(queryClient.getQueryData(pendingInvites.queryKey))
      )
    }

    if (!activeTransport || answering || !current()) {
      return 'cancelled'
    }

    answering = true

    const phases = watchLcu(gameflowPhaseDescriptor, activeTransport)
    const invitations = watchLcu(pendingInvites, activeTransport)
    const { queryKey } = gameflowPhaseDescriptor
    const cache = queryClient.getQueryCache()
    const phaseQuery = cache.find({ exact: true, queryKey })
    const listQuery = cache.find({ exact: true, queryKey: pendingInvites.queryKey })
    const version = phaseQuery?.state.dataUpdateCount
    let cancelled = false
    const stop = cache.subscribe((event) => {
      if (
        event.type === 'updated' &&
        event.action.type === 'success' &&
        (event.query === phaseQuery || event.query === listQuery) &&
        !current()
      ) {
        cancelled = true
      }
    })

    // A transition invalidates this tap even if we are already back in the lobby by the time the reads finish.
    function isWanted() {
      return !cancelled && current() && phases.said.every(canReceive) && invitations.said.every(includesInvite)
    }

    async function refreshPhase() {
      await phases.refresh()

      const latest = phases.said.at(-1)

      // Publish a private veto even when the other GET fails, unless the screen has fresher news.
      if (!canReceive(latest) && queryClient.getQueryState(queryKey)?.dataUpdateCount === version) {
        queryClient.setQueryData(queryKey, latest)
        void queryClient.cancelQueries({ exact: true, queryKey })
      }
    }

    try {
      const [phaseRead, listRead] = await Promise.allSettled([refreshPhase(), invitations.refresh()])

      if (!isWanted()) {
        return 'cancelled'
      }

      if (phaseRead.status === 'rejected' || listRead.status === 'rejected') {
        return false
      }

      const result = await activeTransport.request(path, LcuHttpMethod.POST, undefined, isWanted)

      return result.status >= 200 && result.status < 300
    } catch {
      return isWanted() ? false : 'cancelled'
    } finally {
      stop()
      phases.stop()
      invitations.stop()
      await queryClient.invalidateQueries({ queryKey: invitesDescriptor.queryKey })
      answering = false
    }
  }

  return {
    acceptInvite: (id) => {
      return answer(id, LcuPaths.lobby.receivedInvitationAccept(id))
    },
    declineInvite: (id) => {
      return answer(id, LcuPaths.lobby.receivedInvitationDecline(id))
    },
    get error() {
      return invitesQuery.error
    },
    get invites() {
      return available() && invitesQuery.isSuccess && !invitesQuery.isFetching ? (invitesQuery.data ?? []) : []
    },
    get isLoading() {
      return invitesQuery.isLoading
    },
  }
}
