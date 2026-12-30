import { type Accessor, createMemo } from 'solid-js'

import { useQuery } from '@tanstack/solid-query'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { createLcuQueryOptions, gameMapsDescriptor, gameQueuesDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { readQueryData } from '@/features/champ-select/query-utils'
import { findQueueMap } from '@/features/lobby/create-lobby-utils'

import type { ChampSelectSession } from '@/features/champ-select'

// The map from above, as the client's position assignment shows it: from the south on blue side, the north on red
export function useChampSelectMap(
  session: Accessor<ChampSelectSession | null> | ChampSelectSession | null,
): Accessor<string | undefined> {
  const transport = useSharedLCUTransport()
  const queuesQuery = useQuery(() => {
    return createLcuQueryOptions(gameQueuesDescriptor, transport())
  })
  const mapsQuery = useQuery(() => {
    return createLcuQueryOptions(gameMapsDescriptor, transport())
  })

  return createMemo(() => {
    const currentSession = typeof session === 'function' ? session() : session
    const queues = readQueryData(queuesQuery)
    const maps = readQueryData(mapsQuery)
    const queue = queues?.find(({ id }) => {
      return id === currentSession?.queueId
    })
    const local = currentSession?.myTeam?.find((member) => {
      return member.cellId === currentSession.localPlayerCellId
    })
    const assets = queue ? findQueueMap(queue, maps ?? [])?.assets : undefined
    // ARAM's maps have no view from above: their art, as the lobby shows it
    const art = assets?.[local?.team === 2 ? 'map-north' : 'map-south'] ?? assets?.['gameflow-background']

    return art ? communityDragonGameDataUrl(art) : undefined
  })
}
