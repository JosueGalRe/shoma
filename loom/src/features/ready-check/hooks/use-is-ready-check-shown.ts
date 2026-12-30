import { type Accessor, createMemo } from 'solid-js'

import { useQuery } from '@tanstack/solid-query'

import { createLcuQueryOptions, gameflowPhaseDescriptor, readyCheckDescriptor } from '@/core/lcu/queries'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { useReadyCheckFreshness } from './use-ready-check-freshness'

// The match found is up, over everything but the connection lost notice. The LCU opens and closes it, and declining
export function useIsReadyCheckShown(): Accessor<boolean> {
  const freshness = useReadyCheckFreshness()
  const transport = useSharedLCUTransport()
  const phaseQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowPhaseDescriptor, transport())
  })
  const readyCheckQuery = useQuery(() => {
    return createLcuQueryOptions(readyCheckDescriptor, transport())
  })

  return createMemo(() => {
    const readyCheck = readQueryData(readyCheckQuery)

    return (
      !freshness.isGivenUp &&
      readQueryData(phaseQuery) === 'ReadyCheck' &&
      Boolean(readyCheck) &&
      readyCheck?.playerResponse !== 'Declined'
    )
  })
}
