import type { JSX } from '@solidjs/web'

import type { LobbyFooterMessage } from './lobby-footer-messages'
import type { CustomLobby, CustomLobbySeat } from '@/core/lcu/parsers/custom-lobby'
import type { QuickPlaySlot } from '@/core/lcu/parsers/lobby'
import type { RankedTier } from '@/core/lcu/parsers/regalia'
import type { SummonerId } from '@/core/types/branded'
import type { LobbyMember, LobbyRole, LobbySentInvite } from '@/features/lobby/lobby-store'
import type { RoleSlot } from '@/features/lobby/utils/compute-role-preferences'
import type { QuickPlayPart } from '@/features/lobby/utils/quick-play-slots'
import type { MultiteamLobbyConfig } from '@/features/modes/multiteam-lobby'
import type { IconName } from '@shoma/ui/icon'
import type { StyleXStyles } from '@stylexjs/stylex'

export interface LobbyTitleProps {
  iconUrl?: string
  label: string
  // Owners change the mode from the title; without it the title is plain text
  onChangeMode?: () => void
}

export interface LobbySubteamsProps {
  canInvite: boolean
  config: MultiteamLobbyConfig
  isOpenParty: boolean
  isSettingPartyType: boolean
  members: LobbyMember[]
  onInvite: () => void
  // The local player takes a slot in another team, swapping with whoever sat there
  onMove?: (subteamIndex: number, intraSubteamPosition: number) => void
  // The owner's tap on another member: the client's context menu on them
  onOpenMember?: (member: LobbyMember) => void
  // Only the owner, and not while searching
  onSetPartyType?: (partyType: 'closed' | 'open') => void
  // While searching: the queue timer under the local player's team, the free places closed
  queueStatus?: JSX.Element
}

export interface LobbyPartyProps {
  canInvite: boolean
  // At the arch's bottom, under the focused member's roles: the party switch
  children?: JSX.Element
  members: LobbyMember[]
  // Opens Select Position on the slot of the local player's tile
  onEditRoles?: (slot: RoleSlot) => void
  onInvite: () => void
  // The owner's second tap on another member: the client's context menu on them
  onOpenMember?: (member: LobbyMember) => void
  // Swift Play: opens the picker of a part of one of the local player's two options; for spells, on the key tapped
  onEditQuickPlay?: (option: 0 | 1, part: QuickPlayPart, slot?: RoleSlot) => void
  // While searching (Figma "Contador"): the queue timer in place of the focused member's picks, the free places closed
  queueStatus?: JSX.Element
  // Swift Play shows each member's two options, and their party ready, instead of the roles and tokens
  quickPlay: boolean
  regalia: ReadonlyMap<SummonerId, LobbyMemberRegalia>
  showRoles: boolean
  size: number
}

export interface LobbyQuickPlaySlotsProps {
  onEdit?: (option: 0 | 1, part: QuickPlayPart, slot?: RoleSlot) => void
  slots: QuickPlaySlot[]
}

export interface LobbySlotProps {
  icon?: IconName
  image?: string
  picked: boolean
  size?: 'large' | 'small'
  style?: StyleXStyles
}

export type LobbyCrest =
  | { readonly kind: 'prestige'; readonly theme: number; readonly url: string }
  | { readonly kind: 'ranked'; readonly tier: RankedTier; readonly url: string }

export interface LobbyMemberRegalia {
  bannerUrl?: string
  crest?: LobbyCrest
  tokenUrls: string[]
}

export interface LobbyRoleTileProps {
  onClick?: () => void
  priority: 'primary' | 'secondary'
  role: LobbyRole
}

// Figma "Invite": a friend the sheet offers, with their status line
export interface LobbyInviteFriend {
  iconUrl?: string
  name: string
  status: string
  summonerId: SummonerId
}

export interface LobbyInviteGroupProps {
  friends: LobbyInviteFriend[]
  name: string
  onToggle: (summonerId: SummonerId) => void
  selectedIds: ReadonlySet<SummonerId>
}

export interface LobbyInviteSheetProps {
  // Taken away meanwhile, it sends nothing
  canInvite: boolean
  // The party, which the friend list leaves out
  members: LobbyMember[]
  onInviteFriends: (summonerIds: SummonerId[]) => Promise<void>
  onInviteRiotId: (riotId: string) => Promise<void>
  onOpenChange: (open: boolean) => void
  open: boolean
  // Who hasn't answered one yet is left out too
  sentInvites: LobbySentInvite[]
}

export interface CustomLobbyProps {
  canInvite: boolean
  // The lobby's answer to leaving, or another action, is on its way
  isLeaving: boolean
  isOwner: boolean
  isSettingPartyType: boolean
  lobby: CustomLobby
  // The lobby's players, for their names and icons
  members: LobbyMember[]
  messages: LobbyFooterMessage[]
  onBack: () => void
  onInvite: () => void
  onLeave: () => void
  onSetPartyType: (partyType: 'closed' | 'open') => void
  partyType: string | null
}

export interface CustomLobbyTeamProps {
  // Greys out JOIN and ADD BOT while one is on its way
  actionsDisabled: boolean
  members: LobbyMember[]
  number: number
  onAddBot?: () => void
  onJoin?: () => void
  // The owner's, on a bot's row
  onRemoveBot?: (seat: CustomLobbySeat) => void
  // The local player's lane, on their own row; without it there's no picker
  onPickPosition?: (position: string) => void
  seats: CustomLobbySeat[]
  size: number
}

export interface SettingsSheetProps {
  onOpenChange: (open: boolean) => void
  open: boolean
}

export interface LobbyMemberSheetProps {
  member: LobbyMember | null
  onKick: () => void
  onOpenChange: (open: boolean) => void
  onPromote: () => void
  onSetInvitePrivilege: (allowed: boolean) => void
  open: boolean
}

export interface LobbyKickModalProps {
  name: string
  onKick: () => void
  onOpenChange: (open: boolean) => void
  open: boolean
}

export interface LobbyQueueTimerProps {
  estimatedTime: number | null
  iconUrl: string | undefined
  time: number
}

export interface MatchStatusScreenProps {
  backDisabled?: boolean
  // Why the last Back did nothing
  error?: string
  message: string
  onBack?: () => void
}
