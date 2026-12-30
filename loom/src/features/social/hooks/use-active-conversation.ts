import { type Accessor, createEffect, createMemo } from 'solid-js'

import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'
import { useQueryClient } from '@tanstack/solid-query'

import { conversationsDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import type { LcuConversation } from '@/core/lcu/parsers'

// The chat on screen is the client's active conversation, which the LCU doesn't count unread; the desktop's chat
// Window does the same PUT when it shows one, and the DELETE when it shows none
export function useActiveConversation(conversationId: Accessor<string | undefined> | string | undefined) {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const target = createMemo(
    () => {
      return {
        activeConversationId: typeof conversationId === 'function' ? conversationId() : conversationId,
        activeTransport: transport(),
      }
    },
    {
      equals(previous, next) {
        return previous.activeConversationId === next.activeConversationId && previous.activeTransport === next.activeTransport
      },
    },
  )

  createEffect(target, ({ activeConversationId, activeTransport }) => {
    if (!activeTransport || !activeConversationId) {
      return undefined
    }

    // Clears its badge at once, as the client does before its PUT
    queryClient.setQueryData(conversationsDescriptor.queryKey, (conversations: LcuConversation[] | undefined) => {
      return conversations?.map((conversation) => {
        return conversation.id === activeConversationId ? { ...conversation, unreadCount: 0 } : conversation
      })
    })

    activeTransport.request(LcuPaths.social.activeConversation, LcuHttpMethod.PUT, { id: activeConversationId }).catch(() => {})

    return () => {
      activeTransport.request(LcuPaths.social.activeConversation, LcuHttpMethod.DELETE).catch(() => {})
    }
  })
}
