import { useCallback, useEffect, useRef, useState } from 'react'

import { useQuery } from '@tanstack/react-query'

import { useCancelQueue } from '@/core/lcu/lcu-mutations'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, gameflowPhaseDescriptor, queueSearchDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { vibrate } from '@/features/notifications/notification-manager'

import { readDodgePenalty, readQueueType } from './queue-utils'

import type { UseQueueResult } from './queue-types'
import type { QueueSearchState } from '@/core/lcu/parsers'

export type { UseQueueResult } from './queue-types'

export function useQueue(): UseQueueResult {
  const transport = useSharedLCUTransport()

  const queueQuery = useQuery(createLcuQueryOptions<QueueSearchState>(queueSearchDescriptor, transport))

  useLcuObserverSync(queueSearchDescriptor, transport)

  const gameflowQuery = useQuery(createLcuQueryOptions(gameflowPhaseDescriptor, transport))

  useLcuObserverSync(gameflowPhaseDescriptor, transport)

  const cancelQueueMutation = useCancelQueue()

  const previousTransport = useRef<typeof transport>(null)
  const previousQueueInQueue = useRef(false)
  const isCancellingQueueRef = useRef(false)

  const queueState = queueQuery.data ?? null
  const isInQueue = Boolean(queueState?.isCurrentlyInQueue)
  const isLowPriorityQueue =
    queueState?.searchState === 'AbandonedLowPriorityQueue' || (queueState?.lowPriorityData?.penaltyTimeRemaining ?? 0) > 0
  const queueType = readQueueType(queueState)
  const dodgePenalty = readDodgePenalty(queueState)
  const snapshotTimer = queueState?.timeInQueue ?? 0
  const nextPhase = gameflowQuery.data ?? null
  const snapshotTimerRef = useRef(snapshotTimer)
  const queueStartAnchorRef = useRef<{ base: number; startedAt: number } | null>(null)
  const [tickNow, setTickNow] = useState<number | null>(null)

  useEffect(() => {
    snapshotTimerRef.current = snapshotTimer
  }, [snapshotTimer])

  // Local 1s ticker anchored to the first timeInQueue snapshot. The matchmaking search endpoint
  // 404s transiently at queue start, so the anchor only clears when gameflow leaves Matchmaking.
  useEffect(() => {
    if (!isInQueue) {
      if (nextPhase !== 'Matchmaking') {
        queueStartAnchorRef.current = null
      }

      return undefined
    }

    queueStartAnchorRef.current ??= { base: snapshotTimerRef.current, startedAt: Date.now() }

    const interval = globalThis.setInterval(() => {
      setTickNow(Date.now())
    }, 1000)

    return () => {
      globalThis.clearInterval(interval)
    }
  }, [isInQueue, nextPhase])

  const anchor = queueStartAnchorRef.current
  const elapsed =
    anchor && tickNow !== null && tickNow >= anchor.startedAt ? Math.floor((tickNow - anchor.startedAt) / 1000) : 0
  const timer = anchor ? anchor.base + elapsed : snapshotTimer

  // External system sync: vibration API. The player just started the search, so no system notification
  useEffect(() => {
    if (previousTransport.current !== transport) {
      previousTransport.current = transport
      previousQueueInQueue.current = false
    }

    if (isInQueue && !previousQueueInQueue.current) {
      vibrate()
    }

    previousQueueInQueue.current = isInQueue
  }, [isInQueue, transport])

  const cancelQueue = useCallback(async () => {
    if (isCancellingQueueRef.current) {
      return false
    }

    isCancellingQueueRef.current = true

    try {
      await cancelQueueMutation.mutateAsync()

      return true
    } catch {
      return false
    } finally {
      isCancellingQueueRef.current = false
    }
  }, [cancelQueueMutation])

  return {
    cancelQueue,
    dodgePenalty,
    estimatedTime: queueState?.estimatedQueueTime ?? null,
    gameflowPhase: nextPhase,
    isInQueue,
    isLoading: queueQuery.isLoading,
    isLowPriorityQueue,
    queueType,
    timer,
  }
}
