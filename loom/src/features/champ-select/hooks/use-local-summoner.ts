import type { Accessor } from 'solid-js'

import { useQuery } from '@tanstack/solid-query'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, currentSummonerDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { isLocalPlayer, readPuuid } from '../save-context'

import type { ChampSelectSession } from '../champ-select-actions'

const ASK_AGAIN_MS = 3000
// What an error brings is nobody's account
const summonerDescriptor = { ...currentSummonerDescriptor, strict: true, supersedesReads: true }

// The account's player, as the client says. Champ select may be the first screen, opened on its link or after
// Reconnecting, with nothing asked for before it: it's asked again until it's known and it's the one in the game
export function useLocalSummoner(
  session: Accessor<ChampSelectSession | null> | ChampSelectSession | null,
  isNeeded: Accessor<boolean> | boolean,
): Accessor<Record<string, unknown> | null> {
  const transport = useSharedLCUTransport()

  const readSession = () => {
    return typeof session === 'function' ? session() : session
  }

  const readIsNeeded = () => {
    return typeof isNeeded === 'function' ? isNeeded() : isNeeded
  }

  const query = useQuery(() => {
    const currentTransport = transport()
    const currentSession = readSession()

    return {
      ...createLcuQueryOptions(summonerDescriptor, currentTransport),
      enabled: Boolean(currentTransport) && readIsNeeded(),
      refetchInterval: ({ state }) => {
        return state.status === 'success' && readPuuid(state.data) && isLocalPlayer(currentSession, state.data)
          ? false
          : ASK_AGAIN_MS
      },
    }
  })

  useLcuObserverSync(summonerDescriptor, () => {
    return readIsNeeded() ? transport() : null
  })

  return () => {
    return query.isSuccess ? query.data : null
  }
}
