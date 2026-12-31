import { createMemo } from 'solid-js'

import { localizeMaps, localizeQueues, useLocalizedMaps, useLocalizedQueues } from '@/core/http/cdragon'
import {
  clashTournamentsDescriptor,
  createLcuQueryOptions,
  gameMapsDescriptor,
  gameQueuesDescriptor,
  platformConfigDescriptor,
} from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import {
  getAramMapOptions,
  getModeIcon,
  groupCustomQueuesByMode,
  groupQueuesByMode,
  parseQueueIds,
} from '../create-lobby-utils'

import { readQueryData } from './use-lobby-support'

import type { GameMode, UseCreateLobbyModesResult } from '../create-lobby-types'

const DAY_MS = 24 * 60 * 60 * 1000
const defaultGameQueuesDescriptor = platformConfigDescriptor('LcuSocial', 'DefaultGameQueues')

// The client's open queues grouped as create-lobby modes, with their icons; Clash only shows on a tournament day
export function useCreateLobbyModes(): UseCreateLobbyModesResult {
  const transport = useSharedLCUTransport()
  const queuesQuery = useQuery(() => {
    return createLcuQueryOptions(gameQueuesDescriptor, transport())
  })
  const defaultQueuesQuery = useQuery(() => {
    return createLcuQueryOptions(defaultGameQueuesDescriptor, transport())
  })
  const clashTournamentsQuery = useQuery(() => {
    return createLcuQueryOptions(clashTournamentsDescriptor, transport())
  })
  const mapsQuery = useQuery(() => {
    return createLcuQueryOptions(gameMapsDescriptor, transport())
  })
  const localizedQueuesQuery = useLocalizedQueues()
  const localizedMapsQuery = useLocalizedMaps()

  // Today as of when the screen opened
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

  const queues = createMemo(() => {
    return localizeQueues(readQueryData(queuesQuery) ?? [], readQueryData(localizedQueuesQuery))
  })
  const maps = createMemo(() => {
    return localizeMaps(readQueryData(mapsQuery) ?? [], readQueryData(localizedMapsQuery))
  })
  const isClashVisible = createMemo(() => {
    return (readQueryData(clashTournamentsQuery) ?? []).some(({ scheduleTime }) => {
      return scheduleTime !== undefined && scheduleTime >= startOfToday && scheduleTime < startOfToday + DAY_MS
    })
  })
  const openQueues = createMemo(() => {
    return queues().filter((queue) => {
      return (queue.category === 'PvP' || queue.category === 'VersusAi') && queue.queueAvailability === 'Available'
    })
  })

  const aramMaps = createMemo(() => {
    return getAramMapOptions(maps())
  })
  const customModes = createMemo(() => {
    const currentMaps = maps()

    return groupCustomQueuesByMode(queues()).map((mode): GameMode => {
      return { ...mode, icon: getModeIcon(mode, currentMaps) }
    })
  })
  const modes = createMemo(() => {
    const currentMaps = maps()

    return groupQueuesByMode(openQueues(), parseQueueIds(readQueryData(defaultQueuesQuery)), isClashVisible()).map(
      (mode): GameMode => {
        return { ...mode, icon: getModeIcon(mode, currentMaps) }
      },
    )
  })

  return {
    get aramMaps() {
      return aramMaps()
    },
    get customModes() {
      return customModes()
    },
    get isLoading() {
      return queuesQuery.isLoading || defaultQueuesQuery.isLoading || clashTournamentsQuery.isLoading || mapsQuery.isLoading
    },
    get modes() {
      return modes()
    },
  }
}
