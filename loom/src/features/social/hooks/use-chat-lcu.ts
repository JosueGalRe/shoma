import { type Accessor, createEffect, createMemo } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { useQueryClient } from '@tanstack/solid-query'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { conversationMessagesDescriptor, conversationsDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { RelayClientState } from '@/core/relay/relay-client'
import { useSharedRelayClient } from '@/core/relay/use-relay-client'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { t } from '@/i18n'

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
  return error ? t('social.chat.loadFailed', { message: error.message }) : null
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

export function useChatLCU(
  selectedFriendId: Accessor<Puuid | null> | Puuid | null,
  selectedConversationId?: Accessor<string | null | undefined> | string | null,
): UseChatLCUResult {
  const transport = useSharedLCUTransport()
  const { state: relayState } = useSharedRelayClient()
  const isConnected = createMemo(() => {
    return relayState() === RelayClientState.CONNECTED
  })
  const queryClient = useQueryClient()

  const conversationsQuery = useQuery(() => {
    return createLcuQueryOptions(conversationsDescriptor, transport())
  })

  useLcuObserverSync(conversationsDescriptor, transport)

  // Conversation-level events (new message, unread count) fire on sub-paths, not the list path.
  createEffect(transport, (activeTransport) => {
    if (!activeTransport) {
      return undefined
    }

    const unsubscribe = activeTransport.observe(`${LcuPaths.social.conversations}/*`, () => {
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
  })

  const conversations = createMemo(() => {
    return isConnected() ? (readQueryData(conversationsQuery) ?? []) : []
  })
  const selectedConversation = createMemo(() => {
    const friendId = typeof selectedFriendId === 'function' ? selectedFriendId() : selectedFriendId
    const convId = typeof selectedConversationId === 'function' ? selectedConversationId() : selectedConversationId

    return resolveSelectedConversation(conversations(), friendId, convId)
  })
  const conversationId = createMemo(() => {
    return selectedConversation()?.id
  })

  const messagesDescriptor = createMemo(() => {
    return conversationMessagesDescriptor(conversationId() ?? '')
  })

  const messagesQuery = useQuery(() => {
    const id = conversationId()
    const activeTransport = transport()

    return {
      ...createLcuQueryOptions(messagesDescriptor(), activeTransport),
      enabled: Boolean(id && activeTransport),
    }
  })

  useLcuObserverSync(messagesDescriptor, () => {
    return conversationId() ? transport() : null
  })

  const messageObserverTarget = createMemo(
    () => {
      return { activeConversationId: conversationId(), activeTransport: transport() }
    },
    {
      equals(previous, next) {
        return previous.activeConversationId === next.activeConversationId && previous.activeTransport === next.activeTransport
      },
    },
  )

  // Observe individual message events (e.g. /messages/{id}) to invalidate the list
  createEffect(messageObserverTarget, ({ activeConversationId, activeTransport }) => {
    if (!activeTransport || !activeConversationId) {
      return undefined
    }

    const wildcardPath = `${LcuPaths.social.conversationMessages(activeConversationId)}/*`
    const unsubscribe = activeTransport.observe(wildcardPath, () => {
      queryClient
        .invalidateQueries({
          queryKey: conversationMessagesDescriptor(activeConversationId).queryKey,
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
  })

  const messages = createMemo(() => {
    return isConnected() && conversationId() ? (readQueryData(messagesQuery) ?? []) : []
  })
  const isLoading = createMemo(() => {
    return isConnected() && (conversationsQuery.isLoading || messagesQuery.isLoading)
  })
  const error = createMemo(() => {
    return isConnected() ? formatChatError(conversationsQuery.error ?? messagesQuery.error) : null
  })

  function getConversationForFriend(friendId: Puuid) {
    return findConversationForFriend(conversations(), friendId)
  }

  return {
    get conversations() {
      return conversations()
    },
    get error() {
      return error()
    },
    getConversationForFriend,
    get isLoading() {
      return isLoading()
    },
    get messages() {
      return messages()
    },
  }
}
