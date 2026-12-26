import { useEffect, useEffectEvent } from 'react'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouter } from '@tanstack/react-router'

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
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { replaceUnderSocial } from '@/features/social/hooks/use-social-history'

import { canPick, type LobbyPick } from '../utils/lobby-selectors'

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
export function useLobbySelector(pick: LobbyPick) {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { history } = useRouter()
  const queuesOptions = createLcuQueryOptions(gameQueuesDescriptor, transport)
  const lobby = useQuery(createLcuQueryOptions(lobbySessionDescriptor, transport)).data
  const queuesQuery = useQuery(queuesOptions)
  const isSearching = useQuery(createLcuQueryOptions(queueDescriptor, transport)).data?.isSearching ?? false
  const phase = useQuery(createLcuQueryOptions(gameflowPhaseDescriptor, transport)).data
  const isOffered = !lobby || canPick(pick, lobby, { isSearching, queues: queuesQuery.data ?? [] })
  // Champ select has its own way out of here
  const isGone = !isOffered && !queuesQuery.isLoading && phase !== 'ChampSelect'

  useLcuObserverSync(queueDescriptor, transport)

  const leave = useEffectEvent(() => {
    replaceUnderSocial(history, () => {
      void navigate({ replace: true, to: '/connected/lobby' })
    })
  })

  useEffect(() => {
    if (isGone) {
      leave()
    }
  }, [isGone])

  // To call from the tap itself: from then on, whatever the client says counts
  async function save({ asked, readKey, send, signal }: PickSave): Promise<void> {
    const live = watchLcu(lobbySessionDescriptor, transport)
    const search = watchLcu(queueDescriptor, transport)

    async function writeAllowed(write: () => Promise<unknown>): Promise<void> {
      const [hasQueues] = await Promise.all([
        // Still on its way if the screen has just opened or the connection is just back
        queryClient.query(queuesOptions).then(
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
        queues: queryClient.getQueryData(queuesOptions.queryKey) ?? [],
      }

      if (
        !live.said.every((current) => {
          // With no answer, not even that there's none, only the lobby's own word will do
          const isKnown = hasQueues || current?.[pick.selector === 'isQuickPlay' ? 'showsSlots' : 'showsPositions'] !== null

          return current !== null && isKnown && readKey(current) === readKey(asked) && canPick(pick, current, now)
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

  return { isOffered, save }
}
