import { type Accessor, createMemo } from 'solid-js'

import {
  bannerSkinsDescriptor,
  createLcuQueryOptions,
  playerRegaliaDescriptor,
  summonerRegaliaDescriptor,
} from '@/core/lcu/queries'
import { useQueries, useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'

import { getMemberRegalia } from '../components/lobby-party-utils'

import type { LobbyMemberRegalia } from '../components/lobby-screen-types'
import type { SummonerId } from '@/core/types/branded'
import type { LobbyMember } from '@/features/lobby/lobby-store'

// The challenges summary uses the PUUID; the crest can load independently by summoner id.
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
  const summaryQueries = useQueries(() => {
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

  const crestQueries = useQueries(() => {
    const currentTransport = transport()

    return {
      queries: readMembers().map((member) => {
        return createLcuQueryOptions(summonerRegaliaDescriptor(member.summonerId), currentTransport)
      }),
    }
  })

  return createMemo(() => {
    const bannerSkins = readQueryData(bannerSkinsQuery)

    return new Map(
      readMembers().map((member, index) => {
        const summary = summaryQueries[index]
        const crest = crestQueries[index]

        return [
          member.summonerId,
          getMemberRegalia(summary && readQueryData(summary), bannerSkins, crest && readQueryData(crest)),
        ] as const
      }),
    )
  })
}
