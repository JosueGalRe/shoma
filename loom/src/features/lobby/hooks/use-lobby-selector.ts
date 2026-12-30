import { type Accessor, createEffect, createMemo } from 'solid-js'

import { useQueryClient } from '@tanstack/solid-query'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import {
  createLcuQueryOptions,
  gameflowPhaseDescriptor,
  gameQueuesDescriptor,
  type LobbySession,
  lobbySessionDescriptor,
  queueDescriptor,
  watchLcu,
} from '@/core/lcu/queries'
import { useNavigationStore } from '@/core/navigation'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { canPick, type LobbyPick } from '../utils/lobby-selectors'

import { readQueryData } from './use-lobby-support'

// Asks the client again and, if all it has said since the player's tap allows the change, writes at once
type WriteAllowed = (write: () => Promise<unknown>) => Promise<void>

interface PickSave {
  // The lobby it was picked in, whatever the screen has by the time it's sent
  asked: LobbySession | null
  // What it was picked over, which must still be the same
  readKey: (lobby: LobbySession | null) => string
  // Its writes, each in its own `writeAllowed`, which must send without waiting for anything else
  send: (writeAllowed: WriteAllowed) => Promise<void>
  // Aborted once the player leaves it: nothing else is asked for or sent
  signal?: AbortSignal
}

// Whether the lobby offers what this screen picks, and its save, only while it does. Once it doesn't, as when the PC changes
// Its queue or starts the search, back to the lobby
export function useLobbySelector(pick: Accessor<LobbyPick> | LobbyPick) {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const navigation = useNavigationStore()
  const readPick = () => {
    return typeof pick === 'function' ? pick() : pick
  }

  const queuesOptions = createMemo(() => {
    return createLcuQueryOptions(gameQueuesDescriptor, transport())
  })
  const lobbyQuery = useQuery(() => {
    return createLcuQueryOptions(lobbySessionDescriptor, transport())
  })
  const queuesQuery = useQuery(queuesOptions)
  const queueQuery = useQuery(() => {
    return createLcuQueryOptions(queueDescriptor, transport())
  })
  const phaseQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowPhaseDescriptor, transport())
  })

  const isOffered = createMemo(() => {
    const lobby = readQueryData(lobbyQuery)

    return (
      !lobby ||
      canPick(readPick(), lobby, {
        isSearching: readQueryData(queueQuery)?.isSearching ?? false,
        queues: readQueryData(queuesQuery) ?? [],
      })
    )
  })
  // Champ select has its own way out of here
  const isGone = createMemo(() => {
    return !isOffered() && !queuesQuery.isLoading && readQueryData(phaseQuery) !== 'ChampSelect'
  })

  useLcuObserverSync(queueDescriptor, transport)

  createEffect(isGone, (gone) => {
    if (gone) {
      navigation.replaceScreen({ screen: 'lobby' })
    }
  })

  // To call from the tap itself: from then on, whatever the client says counts
  async function save({ asked, readKey, send, signal }: PickSave): Promise<void> {
    const currentTransport = transport()
    const currentQueuesOptions = queuesOptions()
    const currentPick = readPick()
    const live = watchLcu(lobbySessionDescriptor, currentTransport)
    const search = watchLcu(queueDescriptor, currentTransport)

    async function writeAllowed(write: () => Promise<unknown>): Promise<void> {
      const [hasQueues] = await Promise.all([
        // Still on its way if the screen has just opened or the connection is just back
        queryClient.query(currentQueuesOptions).then(
          () => {
            return true
          },
          () => {
            return false
          },
        ),
        search.refresh(),
      ])

      signal?.throwIfAborted()
      await live.refresh()
      signal?.throwIfAborted()

      const now = {
        isSearching: search.said.some((state) => {
          return state?.isSearching
        }),
        queues: queryClient.getQueryData(currentQueuesOptions.queryKey) ?? [],
      }

      if (
        !live.said.every((current) => {
          // With no answer, not even that there's none, only the lobby's own word will do
          const isKnown =
            hasQueues || current?.[currentPick.selector === 'isQuickPlay' ? 'showsSlots' : 'showsPositions'] !== null

          return current !== null && isKnown && readKey(current) === readKey(asked) && canPick(currentPick, current, now)
        })
      ) {
        throw new Error('The lobby is no longer the one it was picked for')
      }

      await write()
    }

    try {
      await send(writeAllowed)
    } catch (error) {
      if (!signal?.aborted) {
        void queryClient.invalidateQueries({ queryKey: lobbySessionDescriptor.queryKey })
      }

      throw error
    } finally {
      live.stop()
      search.stop()
    }
  }

  return {
    get isOffered() {
      return isOffered()
    },
    save,
  }
}
