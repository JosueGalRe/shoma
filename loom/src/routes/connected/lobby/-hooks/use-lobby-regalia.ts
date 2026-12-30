import { type Accessor, createMemo } from 'solid-js'

import { useQueries, useQuery } from '@tanstack/solid-query'

import { bannerSkinsDescriptor, createLcuQueryOptions, playerRegaliaDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'

import { getMemberRegalia } from '../-components/lobby-party-utils'

import type { LobbyMemberRegalia } from '../-components/lobby-screen-types'
import type { SummonerId } from '@/core/types/branded'
import type { LobbyMember } from '@/features/lobby/lobby-store'

// Each member's banner, border and tokens: one challenges summary per player, plus the banners' art from game data
export function useLobbyRegalia(
  members: Accessor<LobbyMember[]> | LobbyMember[],
): Accessor<Map<SummonerId, LobbyMemberRegalia>> {
  const transport = useSharedLCUTransport()
  const readMembers = () => {
    return typeof members === 'function' ? members() : members
  }

  const bannerSkinsQuery = useQuery(() => {
    return createLcuQueryOptions(bannerSkinsDescriptor, transport())
  })
  const regaliaQueries = useQueries(() => {
    const currentTransport = transport()

    return {
      queries: readMembers().map((member) => {
        return {
          ...createLcuQueryOptions(playerRegaliaDescriptor(member.puuid ?? ''), currentTransport),
          enabled: Boolean(currentTransport && member.puuid),
        }
      }),
    }
  })

  return createMemo(() => {
    const bannerSkins = readQueryData(bannerSkinsQuery)

    return new Map(
      readMembers().map((member, index) => {
        const query = regaliaQueries[index]

        return [member.summonerId, getMemberRegalia(query ? readQueryData(query) : undefined, bannerSkins)] as const
      }),
    )
  })
}
