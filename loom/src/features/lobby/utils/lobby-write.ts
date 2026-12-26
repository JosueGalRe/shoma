import { type LobbySession, lobbySessionDescriptor, watchLcu } from '@/core/lcu/queries'

import type { LcuTransport } from '@/core/relay/lcu-transport'
import type { QueryClient } from '@tanstack/react-query'

// The lobby, and whose client it is
export type LobbyIdentity = Pick<LobbySession, 'localSummonerId' | 'partyId'>

// Writes only into the lobby the player acted on. `write` gets it each way the client has said it meanwhile, checks that
// All of them allow it, and must send without waiting for anything else
export async function writeToLobby(
  { asked, queryClient, transport }: { asked: LobbyIdentity | null; queryClient: QueryClient; transport: LcuTransport | null },
  write: (lobbies: LobbySession[]) => Promise<unknown>,
): Promise<void> {
  const live = watchLcu(lobbySessionDescriptor, transport)

  try {
    await live.refresh()

    const lobbies = live.said.flatMap((lobby) => {
      return lobby?.partyId === asked?.partyId && lobby?.localSummonerId === asked?.localSummonerId ? (lobby ?? []) : []
    })

    if (lobbies.length < live.said.length) {
      throw new Error('The player is no longer in that lobby')
    }

    await write(lobbies)
  } catch (error) {
    void queryClient.invalidateQueries({ queryKey: lobbySessionDescriptor.queryKey })

    throw error
  } finally {
    live.stop()
  }
}
