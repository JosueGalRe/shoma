import { onSettled } from 'solid-js'

import { hashKey, type QueryClient, useQueryClient } from '@tanstack/solid-query'

import { gameflowPhaseDescriptor, readyCheckDescriptor } from '@/core/lcu/queries'
import { createSolidStore } from '@/core/state/create-solid-store'
import { useRelayStore } from '@/core/state/relay-store'

import { deriveReadyCheckStatus, readSecondsLeft } from '../ready-check-utils'

import type { ReadyCheckStatus } from '../ready-check-types'
import type { ReadyCheckSnapshot } from '@/core/lcu/parsers/ready-check'

const READY_CHECK_QUERY_HASH = hashKey(readyCheckDescriptor.queryKey)

interface ReadyCheckFreshness {
  confirmations: number
  drops: number
  // Nobody told whether the match is still there: it isn't shown, which says nothing of it, until the client does
  isGivenUp: boolean
  // One was up as the connection dropped, and the client hasn't said since that there's none: what opens may be another,
  // Though it closed meanwhile, as closing the notice does
  isReturning: boolean
  // What's known of the match is from before the connection dropped, until the client says it again
  isStale: boolean
}

export const useReadyCheckFreshness = createSolidStore<ReadyCheckFreshness>(() => {
  return { confirmations: 0, drops: 0, isGivenUp: false, isReturning: false, isStale: false }
})

// None now, or one still open to answers
function isConfirmation(readyCheck: ReadyCheckSnapshot | null | undefined): boolean {
  return readyCheck === null || readyCheck?.state === 'InProgress'
}

function isMatchUp(queryClient: QueryClient): boolean {
  const readyCheck = queryClient.getQueryData<ReadyCheckSnapshot | null>(readyCheckDescriptor.queryKey)

  return (
    queryClient.getQueryData(gameflowPhaseDescriptor.queryKey) === 'ReadyCheck' &&
    Boolean(readyCheck) &&
    readyCheck?.playerResponse !== 'Declined'
  )
}

// Outside reactive renders, so nothing renders or answers between the news and this. A drop fails what was on its way, so
// Whatever is read or told once connected is the current connection's; that a read was asked for again tells nothing
export function useReadyCheckFreshnessSync(): void {
  const queryClient = useQueryClient()

  onSettled(() => {
    useReadyCheckFreshness.setState({
      isGivenUp: false,
      isReturning: false,
      isStale: useRelayStore.getState().status === 'lost',
    })

    const stopRelay = useRelayStore.subscribe(({ status }, { status: lastStatus }) => {
      if (status === 'lost' && lastStatus !== 'lost') {
        useReadyCheckFreshness.setState(({ drops, isReturning }) => {
          return { drops: drops + 1, isReturning: isReturning || isMatchUp(queryClient), isStale: true }
        })
      }
    })
    const stopReadyCheck = queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type !== 'updated' ||
        event.action.type !== 'success' ||
        event.query.queryHash !== READY_CHECK_QUERY_HASH ||
        useRelayStore.getState().status !== 'connected'
      ) {
        return
      }

      const { confirmations, isStale } = useReadyCheckFreshness.getState()
      const readyCheck = queryClient.getQueryData<ReadyCheckSnapshot | null>(readyCheckDescriptor.queryKey)

      if (readyCheck === null) {
        useReadyCheckFreshness.setState({ isReturning: false })
      }

      if (isStale && isConfirmation(readyCheck)) {
        useReadyCheckFreshness.setState({ confirmations: confirmations + 1, isGivenUp: false, isStale: false })
      }
    })

    return () => {
      stopRelay()
      stopReadyCheck()
    }
  })
}

// As an answer leaves, which carries no match: what the last read or event says, not what was drawn
export function readStatusNow(queryClient: QueryClient): ReadyCheckStatus {
  const readyCheck = queryClient.getQueryData<ReadyCheckSnapshot | null>(readyCheckDescriptor.queryKey) ?? null
  const isOver =
    useReadyCheckFreshness.getState().isStale ||
    queryClient.getQueryData(gameflowPhaseDescriptor.queryKey) !== 'ReadyCheck' ||
    readyCheck?.state !== 'InProgress'

  return isOver ? 'expired' : deriveReadyCheckStatus(readyCheck, readSecondsLeft(readyCheck?.timer ?? 0))
}
