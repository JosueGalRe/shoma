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
import { writeToLobby } from '../utils/lobby-write'

interface PickSave {
  // The lobby it was picked in, whatever the screen has by the time it's sent
  asked: LobbySession | null
  // What it was picked over, which must still be the same
  readKey: (lobby: LobbySession | null) => string
  send: () => Promise<unknown>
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

  async function save({ asked, readKey, send }: PickSave): Promise<void> {
    const search = watchLcu(queueDescriptor, transport)

    try {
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

      await writeToLobby({ asked, queryClient, transport }, async (lobbies) => {
        const now = {
          isSearching: search.said.some((state) => {
            return state?.isSearching
          }),
          queues: queryClient.getQueryData(queuesOptions.queryKey) ?? [],
        }

        if (
          !lobbies.every((current) => {
            // With no answer, not even that there's none, only the lobby's own word will do
            const isKnown = hasQueues || current[pick.selector === 'isQuickPlay' ? 'showsSlots' : 'showsPositions'] !== null

            return isKnown && readKey(current) === readKey(asked) && canPick(pick, current, now)
          })
        ) {
          throw new Error('The lobby is no longer the one it was picked for')
        }

        await send()
      })
    } finally {
      search.stop()
    }
  }

  return { isOffered, save }
}
