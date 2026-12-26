import { useEffect, useMemo } from 'react'

import { LcuPaths } from '@shoma/protocol-contract'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { conversationMessagesDescriptor, conversationsDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { RelayClientState } from '@/core/relay/relay-client'
import { useSharedRelayClient } from '@/core/relay/use-relay-client'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { matchesPuuid } from '../lib/friend-utils'

import type { LcuConversation, LcuConversationMessage } from '@/core/lcu/parsers'
import type { Puuid } from '@/core/types/branded'

export interface UseChatLCUResult {
  conversations: LcuConversation[]
  error: string | null
  getConversationForFriend: (friendId: Puuid) => { id: string } | undefined
  isLoading: boolean
  messages: LcuConversationMessage[]
}

// The client's 1:1 with a friend: type 'chat', with the friend's own id. Any other type is a group (Clash, lobby, champ
// Select), which a message to the friend must never reach; the participants are for a 1:1 with an id of its own
export function findConversationForFriend(conversations: LcuConversation[], friendId: Puuid): { id: string } | undefined {
  const direct = conversations.filter((item) => {
    return item.type === 'chat'
  })
  const conversation =
    direct.find((item) => {
      return matchesPuuid(friendId, item.id)
    }) ??
    direct.find((item) => {
      return (
        item.participantPuuids.length <= 2 &&
        item.participantPuuids.some((pid) => {
          return matchesPuuid(friendId, pid)
        })
      )
    })

  return conversation ? { id: conversation.id } : undefined
}

function formatChatError(error: Error | null): string | null {
  return error ? `Unable to load League chat: ${error.message}` : null
}

function resolveSelectedConversation(
  conversations: LcuConversation[],
  selectedFriendId: Puuid | null,
  selectedConversationId: string | null | undefined,
): { id: string } | undefined {
  if (selectedConversationId) {
    return { id: selectedConversationId }
  }

  if (selectedFriendId) {
    return findConversationForFriend(conversations, selectedFriendId)
  }

  return undefined
}

export function useChatLCU(selectedFriendId: Puuid | null, selectedConversationId?: string | null): UseChatLCUResult {
  const transport = useSharedLCUTransport()
  const { state: relayState } = useSharedRelayClient()
  const isConnected = relayState === RelayClientState.CONNECTED
  const queryClient = useQueryClient()

  const conversationsQuery = useQuery(createLcuQueryOptions(conversationsDescriptor, transport))

  useLcuObserverSync(conversationsDescriptor, transport)

  // Conversation-level events (new message, unread count) fire on sub-paths, not the list path.
  useEffect(() => {
    if (!transport) {
      return undefined
    }

    const unsubscribe = transport.observe(`${LcuPaths.social.conversations}/*`, () => {
      queryClient
        .invalidateQueries({
          queryKey: conversationsDescriptor.queryKey,
        })
        .catch(() => {})
    })

    return () => {
      unsubscribe
        .then((fn) => {
          return fn()
        })
        .catch(() => {})
    }
  }, [transport, queryClient])

  const conversations = isConnected ? (conversationsQuery.data ?? []) : []
  const selectedConversation = resolveSelectedConversation(conversations, selectedFriendId, selectedConversationId)
  const conversationId = selectedConversation?.id

  const messagesDescriptor = useMemo(() => {
    return conversationMessagesDescriptor(conversationId ?? '')
  }, [conversationId])

  const messagesQuery = useQuery({
    ...createLcuQueryOptions(messagesDescriptor, transport),
    enabled: Boolean(conversationId),
  })

  useLcuObserverSync(messagesDescriptor, conversationId ? transport : null)

  // Observe individual message events (e.g. /messages/{id}) to invalidate the list
  useEffect(() => {
    if (!transport || !conversationId) {
      return undefined
    }

    const wildcardPath = `${LcuPaths.social.conversationMessages(conversationId)}/*`
    const unsubscribe = transport.observe(wildcardPath, () => {
      queryClient
        .invalidateQueries({
          queryKey: conversationMessagesDescriptor(conversationId).queryKey,
        })
        .catch(() => {})
    })

    return () => {
      unsubscribe
        .then((fn) => {
          return fn()
        })
        .catch(() => {})
    }
  }, [transport, conversationId, queryClient])

  const messages = isConnected && conversationId ? (messagesQuery.data ?? []) : []
  const isLoading = isConnected && (conversationsQuery.isLoading || messagesQuery.isLoading)
  const error = isConnected ? formatChatError(conversationsQuery.error ?? messagesQuery.error) : null
  const getConversationForFriend = (friendId: Puuid) => {
    return findConversationForFriend(conversations, friendId)
  }

  return {
    conversations,
    error,
    getConversationForFriend,
    isLoading,
    messages,
  }
}
