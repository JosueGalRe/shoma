import { type Accessor, createMemo } from 'solid-js'

import { useQuery } from '@tanstack/solid-query'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { conversationParticipantsDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import type { LcuChatParticipant } from '@/core/lcu/parsers'

const NO_PARTICIPANTS: LcuChatParticipant[] = []

// Who is in a group chat right now, kept live; none without one
export function useChatParticipants(
  conversationId: Accessor<string | undefined> | string | undefined,
): Accessor<LcuChatParticipant[]> {
  const transport = useSharedLCUTransport()
  const readId = () => {
    return typeof conversationId === 'function' ? conversationId() : conversationId
  }
  const descriptor = createMemo(() => {
    return conversationParticipantsDescriptor(readId() ?? '')
  })
  const participantsQuery = useQuery(() => {
    const id = readId()
    const activeTransport = transport()

    return {
      ...createLcuQueryOptions(descriptor(), activeTransport),
      enabled: Boolean(id && activeTransport),
    }
  })

  useLcuObserverSync(descriptor, () => {
    return readId() ? transport() : null
  })

  return createMemo(() => {
    return readId() ? (readQueryData(participantsQuery) ?? NO_PARTICIPANTS) : NO_PARTICIPANTS
  })
}
