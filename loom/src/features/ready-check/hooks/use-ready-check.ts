import { useCallback, useEffect, useRef } from 'react'

import { useQuery, useQueryClient } from '@tanstack/react-query'

import { useAcceptReadyCheck, useDeclineReadyCheck } from '@/core/lcu/lcu-mutations'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, readyCheckDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { relayStoreSelectors, useRelayStore } from '@/core/state/relay-store'
import { useCountdown } from '@/hooks/use-countdown'

import { useReadyCheckStore } from '../ready-check-store'
import { deriveReadyCheckStatus, readSecondsLeft } from '../ready-check-utils'

import { readStatusNow, useReadyCheckFreshness, useReadyCheckFreshnessSync } from './use-ready-check-freshness'

import type { UseReadyCheckResult } from '../ready-check-types'

export type { UseReadyCheckResult } from '../ready-check-types'

// Past the countdown, until the client itself gives up on the match (13s)
const STALE_GRACE_MS = 3000

export function useReadyCheck(): UseReadyCheckResult {
  const acceptState = useReadyCheckStore((state) => {
    return state.accept
  })
  const declineState = useReadyCheckStore((state) => {
    return state.decline
  })
  const transport = useSharedLCUTransport()
  const readyCheckQuery = useQuery(createLcuQueryOptions(readyCheckDescriptor, transport))

  useLcuObserverSync(readyCheckDescriptor, transport)
  useReadyCheckFreshnessSync()

  const queryClient = useQueryClient()
  const { confirmations, drops, isStale } = useReadyCheckFreshness()
  const isConnected = useRelayStore(relayStoreSelectors.status) === 'connected'

  const canAccept = useCallback(() => {
    return readStatusNow(queryClient) === 'pending'
  }, [queryClient])
  const canDecline = useCallback(() => {
    const status = readStatusNow(queryClient)

    return status === 'pending' || status === 'accepted'
  }, [queryClient])

  const acceptMutation = useAcceptReadyCheck(canAccept)
  const declineMutation = useDeclineReadyCheck(canDecline)
  const isRespondingRef = useRef(false)

  const readyCheckSnapshot = readyCheckQuery.data ?? null
  const remainingTimer = readyCheckSnapshot ? readSecondsLeft(readyCheckSnapshot.timer) : 0
  // Confirmed after a drop, it starts over: another match may be at the same second
  const countdown = useCountdown(readyCheckSnapshot ? remainingTimer : 0, undefined, String(confirmations))
  // Past its answers, nothing is left to answer
  const derivedTimer = readyCheckSnapshot?.state === 'InProgress' ? countdown.remaining : 0
  const derivedStatus = deriveReadyCheckStatus(readyCheckSnapshot, derivedTimer)

  const isLeftOver = isStale && isConnected && readyCheckSnapshot !== null && derivedTimer <= 0

  // Back, but nothing says whether it's still there: it doesn't stay up for good
  useEffect(() => {
    if (!isLeftOver) {
      return undefined
    }

    const timeout = setTimeout(() => {
      useReadyCheckFreshness.setState({ isGivenUp: true })
    }, STALE_GRACE_MS)

    return () => {
      clearTimeout(timeout)
    }
  }, [isLeftOver])

  const accept = useCallback(async () => {
    if (!canAccept() || derivedStatus !== 'pending' || isRespondingRef.current) {
      return false
    }

    isRespondingRef.current = true

    try {
      await acceptMutation.mutateAsync()
      acceptState()

      return true
    } catch {
      return false
    } finally {
      isRespondingRef.current = false
    }
  }, [acceptMutation, acceptState, canAccept, derivedStatus])

  // As in the client, accepting doesn't commit: the player can still decline while the countdown runs
  const decline = useCallback(async () => {
    if (
      !canDecline() ||
      (derivedStatus !== 'pending' && derivedStatus !== 'accepted') ||
      derivedTimer <= 0 ||
      isRespondingRef.current
    ) {
      return false
    }

    isRespondingRef.current = true

    try {
      await declineMutation.mutateAsync()
      declineState()

      return true
    } catch {
      return false
    } finally {
      isRespondingRef.current = false
    }
  }, [canDecline, declineMutation, declineState, derivedStatus, derivedTimer])

  return {
    accept,
    clock: confirmations,
    decline,
    drops,
    elapsedSeconds: readyCheckSnapshot?.timer ?? 0,
    isResponding: acceptMutation.isPending || declineMutation.isPending,
    isUpdating: isStale,
    status: derivedStatus,
    timer: derivedTimer,
  }
}
