import { createEffect, createMemo, onCleanup } from 'solid-js'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import {
  createLcuQueryOptions,
  gameflowPhaseDescriptor,
  gameflowSessionDescriptor,
  honorBallotDescriptor,
  honorConfigDescriptor,
} from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useRelayStore } from '@/core/state/relay-store'
import { closeNotification, notify } from '@/features/notifications/notification-manager'

import { isHonorEnabledForMode } from '../honor-utils'

// Notifies the player once per finished match when the honor ballot opens while the app is in the background.
export function HonorNotifications() {
  const transport = useSharedLCUTransport()
  const relay = useRelayStore()

  const phaseQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowPhaseDescriptor, transport())
  })

  const sessionQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowSessionDescriptor, transport())
  })

  const isHonorPhase = createMemo(() => {
    return readQueryData(phaseQuery) === 'PreEndOfGame'
  })

  const configQuery = useQuery(() => {
    return {
      ...createLcuQueryOptions(honorConfigDescriptor, transport()),
      enabled: transport() !== null && isHonorPhase(),
    }
  })

  const isHonorAllowed = createMemo(() => {
    const config = readQueryData(configQuery)

    if (!config) {
      return false
    }

    const gameMode = readQueryData(sessionQuery)?.queue?.gameMode

    return isHonorEnabledForMode(config.enabled, gameMode)
  })

  const ballotQuery = useQuery(() => {
    return {
      ...createLcuQueryOptions(honorBallotDescriptor, transport()),
      enabled: transport() !== null && isHonorPhase() && isHonorAllowed(),
    }
  })

  useLcuObserverSync(gameflowPhaseDescriptor, transport)

  useLcuObserverSync(gameflowSessionDescriptor, transport)

  useLcuObserverSync(() => {
    return { ...honorBallotDescriptor, isUpdatesOnly: ballotQuery.isSuccess }
  }, transport)

  const ballot = createMemo(() => {
    return isHonorPhase() && isHonorAllowed() ? (readQueryData(ballotQuery) ?? null) : null
  })

  const ballotKey = createMemo(() => {
    const current = ballot()

    if (!current) {
      return null
    }

    const votesRemaining = Math.max(0, current.totalVotes - current.honoredPlayers.length)

    if (votesRemaining === 0) {
      return null
    }

    if (current.gameId > 0) {
      return String(current.gameId)
    }

    return [...current.eligibleAllies, ...current.eligibleOpponents]
      .map((candidate) => {
        return candidate.puuid
      })
      .join(',')
  })

  const secondsToVote = createMemo(() => {
    return readQueryData(configQuery)?.secondsToVote ?? 40
  })

  const isLost = createMemo(() => {
    return relay.status === 'lost'
  })

  const notifiedGames = new Set<string>()
  let updatedAtLoss: number | null = null
  let activeKey: string | null = null

  createEffect(
    () => {
      return { lost: isLost(), updatedAt: ballotQuery.dataUpdatedAt }
    },
    ({ lost, updatedAt }) => {
      if (lost) {
        updatedAtLoss = updatedAt
      }
    },
  )

  if (typeof document !== 'undefined') {
    const handleVisibility = () => {
      if (!document.hidden && activeKey !== null) {
        closeNotification('honor-ready')
      }
    }

    document.addEventListener('visibilitychange', handleVisibility)

    onCleanup(() => {
      document.removeEventListener('visibilitychange', handleVisibility)
    })
  }

  onCleanup(() => {
    if (activeKey !== null) {
      closeNotification('honor-ready')
      activeKey = null
    }
  })

  createEffect(
    () => {
      return {
        key: ballotKey(),
        lost: isLost(),
        seconds: secondsToVote(),
        updatedAt: ballotQuery.dataUpdatedAt,
      }
    },
    ({ key, lost, seconds, updatedAt }) => {
      if (activeKey !== null && activeKey !== key) {
        closeNotification('honor-ready')
      }

      activeKey = key

      if (key === null || lost || updatedAt === updatedAtLoss) {
        return
      }

      if (typeof document !== 'undefined' && !document.hidden) {
        return
      }

      if (!notifiedGames.has(key)) {
        notifiedGames.add(key)
        notify('honor-ready', {}, seconds)
      }
    },
  )

  return null
}
