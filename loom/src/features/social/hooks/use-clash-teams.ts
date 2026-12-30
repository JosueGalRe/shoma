import { type Accessor, createMemo } from 'solid-js'

import { useQuery } from '@tanstack/solid-query'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { clashChatRostersDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { readClashTeams } from '../lib/clash-teams'

import { useChatLCU } from './use-chat-lcu'

import type { ClashTeam } from '../social-types'

// The player's Clash teams whose group chat the client joined
export function useClashTeams(): Accessor<ClashTeam[]> {
  const transport = useSharedLCUTransport()
  const chat = useChatLCU(null)
  const rostersQuery = useQuery(() => {
    return createLcuQueryOptions(clashChatRostersDescriptor, transport())
  })

  useLcuObserverSync(clashChatRostersDescriptor, transport)

  return createMemo(() => {
    return readClashTeams(chat.conversations, readQueryData(rostersQuery) ?? [])
  })
}
