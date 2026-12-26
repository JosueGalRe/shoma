import { useQuery } from '@tanstack/react-query'

import { createLcuQueryOptions, gameflowPhaseDescriptor, readyCheckDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { useReadyCheckFreshness } from './use-ready-check-freshness'

// The match found is up, over everything but the connection lost notice. The LCU opens and closes it, and declining
export function useIsReadyCheckShown(): boolean {
  const isGivenUp = useReadyCheckFreshness((state) => {
    return state.isGivenUp
  })
  const transport = useSharedLCUTransport()
  const phase = useQuery(createLcuQueryOptions(gameflowPhaseDescriptor, transport)).data
  const readyCheck = useQuery(createLcuQueryOptions(readyCheckDescriptor, transport)).data

  return !isGivenUp && phase === 'ReadyCheck' && Boolean(readyCheck) && readyCheck?.playerResponse !== 'Declined'
}
