import { useQueryClient } from '@tanstack/solid-query'

import { useInvitePlayer } from '@/core/lcu/lcu-mutations'
import { queueDescriptor, sentInvitesDescriptor, watchLcu } from '@/core/lcu/queries'
import { useMutation } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { canInviteOthers, isInvited } from '../utils/lobby-invites'
import { type LobbyIdentity, writeToLobby } from '../utils/lobby-write'

import type { SummonerId } from '@/core/types/branded'

export interface LobbyInvitation {
  // A party change observed earlier in a batch invalidates even a later read with the original IDs.
  readonly isCurrent?: () => boolean
  // The lobby the player asked it for
  lobby: LobbyIdentity | null
  summonerId: SummonerId
}

// Invites someone to that lobby, if the client still takes it. Whether it was sent: who came in or was invited meanwhile
// Needs nothing
export function useInviteToLobby() {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const invite = useInvitePlayer()

  return useMutation<boolean, Error, LobbyInvitation>(() => {
    return {
      mutationFn: async ({ isCurrent, lobby: asked, summonerId }: LobbyInvitation): Promise<boolean> => {
        const currentTransport = transport()
        const queue = watchLcu(queueDescriptor, currentTransport)
        const sentInvites = watchLcu(sentInvitesDescriptor, currentTransport)
        let isNeeded = true

        try {
          await Promise.all([queue.refresh(), sentInvites.refresh()])

          await writeToLobby({ asked, queryClient, transport: currentTransport }, async (lobbies) => {
            const isSearching = queue.said.some((state) => {
              return state?.isSearching
            })
            const [isIn, ...others] = lobbies.flatMap((lobby) => {
              const isMember = lobby.members.some((member) => {
                return member.summonerId === summonerId
              })

              return sentInvites.said.map((invites) => {
                return isMember || isInvited(invites ?? [], summonerId)
              })
            })

            if (
              others.some((other) => {
                return other !== isIn
              }) ||
              !lobbies.every((lobby) => {
                return canInviteOthers(lobby, isSearching)
              })
            ) {
              throw new Error('The lobby may take no invitation for them from the player anymore')
            }

            isNeeded = !isIn && (isCurrent?.() ?? true)

            if (isNeeded) {
              await invite.mutate(summonerId)
            }
          })
        } finally {
          queue.stop()
          sentInvites.stop()
        }

        return isNeeded
      },
    }
  })
}
