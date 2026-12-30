import type { JSX } from '@solidjs/web'
import type { Accessor } from 'solid-js'

import type { LcuChatParticipant } from '@/core/lcu/parsers'
import type { Puuid as PuuidType, SummonerId as SummonerIdType } from '@/core/types/branded'
import type { StyleXStyles } from '@stylexjs/stylex'

export type FriendStatus = 'online' | 'away' | 'busy' | 'offline'

export type FriendActivity = 'in-game' | 'champ-select' | 'in-queue' | 'in-lobby'

export interface Friend {
  activity?: FriendActivity
  gameMode?: string
  group: string
  iconId?: number
  id: PuuidType
  isOnMobile?: boolean
  mapId?: number
  name: string
  product?: string
  queueId?: number
  status: FriendStatus
  summonerId: SummonerIdType
}

export interface SocialChatMessage {
  friendId: string
  id: string
  isOutgoing: boolean
  senderIconId?: number
  senderName?: string
  text: string
  timestamp: number
  type: string
}

export interface MapChatMessagesContext {
  activeConversation: { participantNames: string[]; participantPuuids: string[] } | undefined
  currentUserPuuid: string | undefined
  friends: Friend[]
  participants?: LcuChatParticipant[]
}

export interface SocialLayerProps {
  // Right of the title, e.g. Add Friend
  actions?: JSX.Element
  backLabel: string
  children: JSX.Element
  // Between the back arrow and the title, e.g. the friend's picture in a chat
  leading?: JSX.Element
  onOpenChange: (open: boolean) => void
  open: boolean
  // In a wide window, the panel beside the screens it docks in
  panel?: HTMLElement | null
  // Always open there, as Social is: no back arrow, and it doesn't take the focus
  pinned?: boolean
  // Under the title, e.g. what the friend is doing; '' keeps its line until it has something
  subtitle?: string
  title: string
  // Social's title is larger than a chat's
  titleStyle: StyleXStyles
  // The whole window instead of the app's 480px column, as the chat takes it
  wide?: boolean
}

export interface SocialEmptyProps {
  children: string
  // The client's poro: puzzled for an empty list or chat, sad for no one played with recently
  poro: 'question' | 'sad'
  style?: StyleXStyles
}

export interface FriendGroupProps {
  // The group's rows, each an <li>
  children: JSX.Element
  title: string
  // Its friends' unread messages, counted on the name while it's folded
  unread?: number
}

export interface FriendRowProps {
  iconUrl: string | undefined
  name: string
  online: boolean
  onSelect: () => void
  status: string
  unread: number
}

export interface UnreadBadgeProps {
  count: number
}

export interface SheetProps {
  // Its button in Social, which the window's width may have made anew since
  opener: Accessor<HTMLButtonElement | null>
  onOpenChange: (open: boolean) => void
  open: boolean
}

export interface AddFriendSheetProps extends SheetProps {
  friends: Friend[]
}

export interface ClashTeam {
  conversationId: string
  logoUrl: string | undefined
  // Null while the team is still forming, which the client calls a pending team
  name: string | null
  shortName: string
}

// What a chat is with: a friend, 1:1, or a Clash team, a group
export type ChatTarget = { friend: Friend; kind: 'friend' } | { kind: 'clash'; team: ClashTeam }

// The chat's title bar: the friend's or the team's picture, name and status line
export interface ChatHeader {
  iconUrl: string | undefined
  online: boolean
  subtitle: string
  title: string
}

export interface ChatScreenProps extends Omit<SheetProps, 'opener'> {
  // Social's panel in a wide window, where it opens instead of over the screen
  panel: HTMLElement | null
  target: ChatTarget | null
}

export interface SocialScreenProps {
  // The panel beside the screens in a wide window, where Social stays open; null over the screens, from the top bar
  panel: HTMLElement | null
  // Open, but not shown until the screens' sheet closes
  waiting: boolean
}

export interface ChatMessagesProps {
  isLoading: boolean
  messages: SocialChatMessage[]
  // The local player's profile icon, by their own messages
  ownIconId: number | undefined
}

export interface ChatInviteButtonProps {
  friend: Friend
}

export interface ClashTeamRowProps {
  onSelect: () => void
  team: ClashTeam
  unread: number
}

export interface RecentPlayer {
  championId: number
  gameName: string
  puuid: string
  tagLine: string
}
