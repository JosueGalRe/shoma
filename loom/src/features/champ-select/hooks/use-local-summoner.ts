import { useQuery } from '@tanstack/react-query'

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
export function useLocalSummoner(session: ChampSelectSession | null, isNeeded: boolean): Record<string, unknown> | null {
  const transport = useSharedLCUTransport()

  const query = useQuery({
    ...createLcuQueryOptions(summonerDescriptor, transport),
    enabled: Boolean(transport) && isNeeded,
    refetchInterval: ({ state }) => {
      return state.status === 'success' && readPuuid(state.data) && isLocalPlayer(session, state.data) ? false : ASK_AGAIN_MS
    },
  })

  useLcuObserverSync(summonerDescriptor, isNeeded ? transport : null)

  return query.isSuccess ? query.data : null
}
