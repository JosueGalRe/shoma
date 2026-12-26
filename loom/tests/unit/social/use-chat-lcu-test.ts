import { describe, expect, test } from 'vitest'

import { Puuid } from '../../../src/core/types/branded'
import { findConversationForFriend } from '../../../src/features/social/hooks/use-chat-lcu'

import type { LcuConversation } from '../../../src/core/lcu/parsers'

describe('findConversationForFriend', () => {
  test('finds conversation when friend is a participant', () => {
    const conversations: LcuConversation[] = [
      { id: 'conv-1', participantNames: ['First', 'Second'], participantPuuids: ['puuid-a', 'puuid-b'], type: 'chat', unreadCount: 0 },
      { id: 'conv-2', participantNames: ['Third'], participantPuuids: ['puuid-c'], type: 'chat', unreadCount: 0 },
    ]

    expect(findConversationForFriend(conversations, Puuid('puuid-b'))).toEqual({ id: 'conv-1' })
  })

  test('returns undefined when friend has no conversation', () => {
    const conversations: LcuConversation[] = [
      { id: 'conv-1', participantNames: ['First'], participantPuuids: ['puuid-a'], type: 'chat', unreadCount: 0 },
    ]

    expect(findConversationForFriend(conversations, Puuid('puuid-x'))).toBeUndefined()
  })

  test('returns undefined for empty conversations', () => {
    expect(findConversationForFriend([], Puuid('puuid-a'))).toBeUndefined()
  })

  test('skips a group the friend is in, listed first, for their 1:1', () => {
    const conversations: LcuConversation[] = [
      { id: 'team', participantNames: [], participantPuuids: ['puuid-a', 'me'], type: 'clash', unreadCount: 0 },
      { id: 'room', participantNames: [], participantPuuids: ['puuid-a'], type: 'customGame', unreadCount: 0 },
      { id: 'puuid-a@la1.pvp.net', participantNames: [], participantPuuids: [], type: 'chat', unreadCount: 0 },
    ]

    expect(findConversationForFriend(conversations, Puuid('puuid-a@la1.pvp.net'))).toEqual({ id: 'puuid-a@la1.pvp.net' })
  })

  test('finds none when the friend is only in groups', () => {
    const conversations: LcuConversation[] = [
      { id: 'team', participantNames: ['Krynos'], participantPuuids: ['puuid-a', 'me'], type: 'clash', unreadCount: 0 },
      { id: 'group', participantNames: [], participantPuuids: ['puuid-a', 'puuid-b', 'me'], type: 'chat', unreadCount: 0 },
    ]

    expect(findConversationForFriend(conversations, Puuid('puuid-a'))).toBeUndefined()
  })

  test("prefers the 1:1 with the friend's own id over another they are listed in", () => {
    const conversations: LcuConversation[] = [
      { id: 'puuid-b', participantNames: [], participantPuuids: ['puuid-a', 'puuid-b'], type: 'chat', unreadCount: 0 },
      { id: 'puuid-a', participantNames: [], participantPuuids: [], type: 'chat', unreadCount: 0 },
    ]

    expect(findConversationForFriend(conversations, Puuid('puuid-a'))).toEqual({ id: 'puuid-a' })
  })
})
