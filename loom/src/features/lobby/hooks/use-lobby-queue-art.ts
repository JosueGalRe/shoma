import { type Accessor, createMemo } from 'solid-js'

import { localizeMap, localizeQueue, useLocalizedMaps, useLocalizedQueues } from '@/core/http/cdragon'
import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { createLcuQueryOptions, gameMapsDescriptor, gameQueuesDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { findQueueMap } from '@/features/lobby/create-lobby-utils'

import { readQueryData } from './use-lobby-support'

// The lobby's queue as the client draws it: its name, its mode's icon and its map's art
export function useLobbyQueueArt(queueId: Accessor<number | null> | number | null) {
  const transport = useSharedLCUTransport()
  const queuesQuery = useQuery(() => {
    return createLcuQueryOptions(gameQueuesDescriptor, transport())
  })
  const mapsQuery = useQuery(() => {
    return createLcuQueryOptions(gameMapsDescriptor, transport())
  })
  const localizedQueuesQuery = useLocalizedQueues()
  const localizedMapsQuery = useLocalizedMaps()

  const resolvedQueueId = createMemo(() => {
    return typeof queueId === 'function' ? queueId() : queueId
  })

  const art = createMemo(() => {
    const id = resolvedQueueId()
    const rawQueue = readQueryData(queuesQuery)?.find((entry) => {
      return entry.id === id
    })
    const queue = rawQueue ? localizeQueue(rawQueue, readQueryData(localizedQueuesQuery)) : undefined
    const rawMap = queue ? findQueueMap(queue, readQueryData(mapsQuery) ?? []) : undefined
    const map = rawMap ? localizeMap(rawMap, readQueryData(localizedMapsQuery)) : undefined
    const icon = map?.assets['game-select-icon-active']
    const background = map?.assets['gameflow-background']
    const readyCheck = map?.assets['ready-check-background']

    return {
      backgroundUrl: background ? communityDragonGameDataUrl(background) : undefined,
      description: queue?.description,
      iconUrl: icon ? communityDragonGameDataUrl(icon) : undefined,
      mapId: queue?.mapId,
      mapName: map?.name,
      playersPerTeam: queue?.numPlayersPerTeam,
      readyCheckUrl: readyCheck ? communityDragonGameDataUrl(readyCheck) : undefined,
    }
  })

  return {
    get backgroundUrl() {
      return art().backgroundUrl
    },
    get description() {
      return art().description
    },
    get iconUrl() {
      return art().iconUrl
    },
    get mapId() {
      return art().mapId
    },
    get mapName() {
      return art().mapName
    },
    get playersPerTeam() {
      return art().playersPerTeam
    },
    get readyCheckUrl() {
      return art().readyCheckUrl
    },
  }
}
