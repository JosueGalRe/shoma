import { createEffect, createMemo } from 'solid-js'

import { useQueryClient } from '@tanstack/solid-query'

import { useAcceptReadyCheck, useDeclineReadyCheck } from '@/core/lcu/lcu-mutations'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, readyCheckDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useRelayStore } from '@/core/state/relay-store'
import { useNotificationActions } from '@/features/notifications/use-notification-actions'
import { useCountdown } from '@/hooks/use-countdown'

import { useReadyCheckStore } from '../ready-check-store'
import { deriveReadyCheckStatus, readSecondsLeft } from '../ready-check-utils'

import { readStatusNow, useReadyCheckFreshness, useReadyCheckFreshnessSync } from './use-ready-check-freshness'

import type { UseReadyCheckResult } from '../ready-check-types'

export type { UseReadyCheckResult } from '../ready-check-types'

// Past the countdown, until the client itself gives up on the match (13s)
const STALE_GRACE_MS = 3000

export function useReadyCheck(): UseReadyCheckResult {
  const readyCheckStore = useReadyCheckStore()
  const transport = useSharedLCUTransport()
  const readyCheckQuery = useQuery(() => {
    return createLcuQueryOptions(readyCheckDescriptor, transport())
  })

  useLcuObserverSync(readyCheckDescriptor, transport)
  useReadyCheckFreshnessSync()

  const queryClient = useQueryClient()
  const freshness = useReadyCheckFreshness()
  const relay = useRelayStore()

  function canAccept() {
    return readStatusNow(queryClient) === 'pending'
  }

  function canDecline() {
    const status = readStatusNow(queryClient)

    return status === 'pending' || status === 'accepted'
  }

  const acceptMutation = useAcceptReadyCheck(canAccept)
  const declineMutation = useDeclineReadyCheck(canDecline)
  let isResponding = false

  const readyCheckSnapshot = createMemo(() => {
    return readQueryData(readyCheckQuery) ?? null
  })
  const remainingTimer = createMemo(() => {
    const snapshot = readyCheckSnapshot()

    return snapshot ? readSecondsLeft(snapshot.timer) : 0
  })
  // Confirmed after a drop, it starts over: another match may be at the same second
  const countdown = useCountdown(
    () => {
      return readyCheckSnapshot() ? remainingTimer() : 0
    },
    undefined,
    () => {
      return String(freshness.confirmations)
    },
  )
  // Past its answers, nothing is left to answer
  const derivedTimer = createMemo(() => {
    return readyCheckSnapshot()?.state === 'InProgress' ? countdown.remaining : 0
  })
  const derivedStatus = createMemo(() => {
    return deriveReadyCheckStatus(readyCheckSnapshot(), derivedTimer())
  })

  const isLeftOver = createMemo(() => {
    return freshness.isStale && relay.status === 'connected' && readyCheckSnapshot() !== null && derivedTimer() <= 0
  })

  // Back, but nothing says whether it's still there: it doesn't stay up for good
  createEffect(isLeftOver, (leftOver) => {
    if (!leftOver) {
      return undefined
    }

    const timeout = setTimeout(() => {
      useReadyCheckFreshness.setState({ isGivenUp: true })
    }, STALE_GRACE_MS)

    return () => {
      clearTimeout(timeout)
    }
  })

  async function accept(): Promise<boolean> {
    if (!canAccept() || derivedStatus() !== 'pending' || isResponding) {
      return false
    }

    isResponding = true

    try {
      await acceptMutation.mutate()
      readyCheckStore.accept()

      return true
    } catch {
      return false
    } finally {
      isResponding = false
    }
  }

  // As in the client, accepting doesn't commit: the player can still decline while the countdown runs
  async function decline(): Promise<boolean> {
    const status = derivedStatus()

    if (!canDecline() || (status !== 'pending' && status !== 'accepted') || derivedTimer() <= 0 || isResponding) {
      return false
    }

    isResponding = true

    try {
      await declineMutation.mutate()
      readyCheckStore.decline()

      return true
    } catch {
      return false
    } finally {
      isResponding = false
    }
  }

  useNotificationActions({ accept, decline })

  return {
    accept,
    get clock() {
      return freshness.confirmations
    },
    decline,
    get drops() {
      return freshness.drops
    },
    get elapsedSeconds() {
      return readyCheckSnapshot()?.timer ?? 0
    },
    get isResponding() {
      return acceptMutation.isPending || declineMutation.isPending
    },
    get isUpdating() {
      return freshness.isStale
    },
    get status() {
      return derivedStatus()
    },
    get timer() {
      return derivedTimer()
    },
  }
}
