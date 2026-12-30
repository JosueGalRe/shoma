import { useQuery } from '@/core/query'

import { createLiveClientQueryOptions, gameStatsDescriptor } from './live-client-queries'
import { useSharedLiveClientTransport } from './live-client-transport'

import type { GameStats } from './parsers/game-stats'
import type { QueryObserverResult } from '@tanstack/solid-query'

export function useGameStats(): QueryObserverResult<GameStats | null> {
  const transport = useSharedLiveClientTransport()

  return useQuery(() => {
    return createLiveClientQueryOptions(gameStatsDescriptor, transport())
  })
}
