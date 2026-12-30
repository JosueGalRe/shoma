import { createMemo } from 'solid-js'

import { readUnreadCounts } from '../lib/chat-utils'

import { useChatLCU } from './use-chat-lcu'

// The client's unread badges: by conversation (a friend's 1:1 has the friend's id) and in all
export function useUnreadChats() {
  const chat = useChatLCU(null)
  const byConversation = createMemo(() => {
    return readUnreadCounts(chat.conversations)
  })
  const total = createMemo(() => {
    let countTotal = 0

    for (const count of byConversation().values()) {
      countTotal += count
    }

    return countTotal
  })

  return {
    get byConversation() {
      return byConversation()
    },
    get total() {
      return total()
    },
  }
}
