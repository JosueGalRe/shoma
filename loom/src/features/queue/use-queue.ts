import { createEffect, createMemo, createSignal, untrack } from 'solid-js'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, gameflowPhaseDescriptor, queueSearchDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { vibrate } from '@/features/notifications/notification-manager'

import { readDodgePenalty, readQueueType } from './queue-utils'

import type { UseQueueResult } from './queue-types'
import type { QueueSearchState } from '@/core/lcu/parsers'
import type { LcuTransport } from '@/core/relay/lcu-transport'

export type { UseQueueResult } from './queue-types'

function readQueryData<T>(query: { data: T | undefined; isRefetchError: boolean; isSuccess: boolean }): T | undefined {
  return query.isSuccess || query.isRefetchError ? query.data : undefined
}

export function useQueue(): UseQueueResult {
  const transport = useSharedLCUTransport()

  const queueQuery = useQuery(() => {
    return createLcuQueryOptions<QueueSearchState>(queueSearchDescriptor, transport())
  })

  useLcuObserverSync(queueSearchDescriptor, transport)

  const gameflowQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowPhaseDescriptor, transport())
  })

  useLcuObserverSync(gameflowPhaseDescriptor, transport)

  const queueState = createMemo(() => {
    return readQueryData(queueQuery) ?? null
  })
  const isInQueue = createMemo(() => {
    return Boolean(queueState()?.isCurrentlyInQueue)
  })
  const isLowPriorityQueue = createMemo(() => {
    const state = queueState()

    return state?.searchState === 'AbandonedLowPriorityQueue' || (state?.lowPriorityData?.penaltyTimeRemaining ?? 0) > 0
  })
  const queueType = createMemo(() => {
    return readQueueType(queueState())
  })
  const dodgePenalty = createMemo(() => {
    return readDodgePenalty(queueState())
  })
  const snapshotTimer = createMemo(() => {
    return queueState()?.timeInQueue ?? 0
  })
  const nextPhase = createMemo(() => {
    return readQueryData(gameflowQuery) ?? null
  })

  // Anchor the local 1s ticker to the first timeInQueue snapshot. The matchmaking search endpoint
  // 404s transiently at queue start, so the anchor only clears when gameflow leaves Matchmaking.
  const anchor = createMemo<{ base: number; startedAt: number } | null>((previous) => {
    if (!isInQueue()) {
      return nextPhase() === 'Matchmaking' ? (previous ?? null) : null
    }

    return previous ?? { base: untrack(snapshotTimer), startedAt: Date.now() }
  })
  const [tickNow, setTickNow] = createSignal<number | null>(null)

  createEffect(isInQueue, (inQueue) => {
    if (!inQueue) {
      return undefined
    }

    const interval = globalThis.setInterval(() => {
      setTickNow(Date.now())
    }, 1000)

    return () => {
      globalThis.clearInterval(interval)
    }
  })

  const timer = createMemo(() => {
    const currentAnchor = anchor()
    const now = tickNow()
    const elapsed =
      currentAnchor && now !== null && now >= currentAnchor.startedAt ? Math.floor((now - currentAnchor.startedAt) / 1000) : 0

    return currentAnchor ? currentAnchor.base + elapsed : snapshotTimer()
  })

  let previousTransport: LcuTransport | null = null
  let previousQueueInQueue = false

  // External system sync: vibration API. The player just started the search, so no system notification
  createEffect(
    () => {
      return { currentTransport: transport(), inQueue: isInQueue() }
    },
    ({ currentTransport, inQueue }) => {
      if (previousTransport !== currentTransport) {
        previousTransport = currentTransport
        previousQueueInQueue = false
      }

      if (inQueue && !previousQueueInQueue) {
        vibrate()
      }

      previousQueueInQueue = inQueue
    },
  )

  return {
    get dodgePenalty() {
      return dodgePenalty()
    },
    get estimatedTime() {
      return queueState()?.estimatedQueueTime ?? null
    },
    get gameflowPhase() {
      return nextPhase()
    },
    get isGameflowLoading() {
      return gameflowQuery.isPending || gameflowQuery.isFetching
    },
    get isInQueue() {
      return isInQueue()
    },
    get isLoading() {
      return queueQuery.isLoading
    },
    get isLowPriorityQueue() {
      return isLowPriorityQueue()
    },
    get queueType() {
      return queueType()
    },
    retryGameflowPhase: () => {
      void gameflowQuery.refetch()
    },
    get timer() {
      return timer()
    },
  }
}
