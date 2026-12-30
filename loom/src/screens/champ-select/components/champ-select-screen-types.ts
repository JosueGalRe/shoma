import type { ChampSelectStage } from './champ-select-screen-utils'
import type { ChampSelectTrade } from '@/core/lcu/parsers/champ-select'
import type { ChampionSkin } from '@/core/lcu/parsers/skins'
import type { ChampSelectMember, UseChampSelectResult } from '@/features/champ-select'
import type { CompanionEditor } from '@/features/champ-select/hooks/use-companion-editor'
import type { EmoteEditor } from '@/features/champ-select/hooks/use-emote-editor'

export type ChampSelectTab = 'champion' | 'companion' | 'emote' | 'picks' | 'rune' | 'spell' | 'ward'

export interface ChampSelectPanelProps {
  // The "Bottom Action" between the teams and the tabs, where the panel puts its button
  actionSlot: HTMLElement | null
  champSelect: UseChampSelectResult
}

export interface SpellsPanelProps extends ChampSelectPanelProps {
  isChecking: boolean
}

// What's open in one closes in another (`useOpenIn`)
interface ContextProps {
  contextId: number
}

export interface AramPanelProps {
  champSelect: UseChampSelectResult
}

export interface ChampionPanelProps extends ChampSelectPanelProps, ContextProps {
  stage: ChampSelectStage
}

export interface ChampionPickPanelProps extends ChampSelectPanelProps, ContextProps {
  stage: ChampSelectStage
}

export interface BanRowProps {
  champSelect: UseChampSelectResult
}

export interface BanRowSlotProps {
  // Null while the ban is still to come, or when the player banned nothing
  championId: number | null
  isAlly: boolean
  // Still to come: the other team's stay so until the reveal
  isPending: boolean
  name: string
}

export interface BansRevealProps {
  champSelect: UseChampSelectResult
}

export interface BannedChampionProps {
  // Null when the player banned nothing
  championId: number | null
  name: string
}

export interface EmotesPanelProps extends ChampSelectPanelProps, ContextProps {
  editor: EmoteEditor
}

export interface CompanionsPanelProps extends ContextProps {
  actionSlot: HTMLElement | null
  editor: CompanionEditor
}

export interface PicksPanelProps extends ChampSelectPanelProps, ContextProps {
  companions: CompanionEditor
  emotes: EmoteEditor
  hasWards: boolean
  isPickingCards: boolean
  isStarting: boolean
  onOpenTab: (tab: ChampSelectTab) => void
}

export interface ChampSelectActionProps {
  disabled: boolean
  label: string
  // Over the buttons, with a second one
  note?: { isError?: boolean; text: string }
  onClick: (button: HTMLElement) => void
  secondary?: { disabled?: boolean; label: string; onClick: (button: HTMLElement) => void }
  slot: HTMLElement | null
}

export interface ChampSelectHeaderProps {
  secondsLeft: number
  secondsTotal: number
  title: string
  tone: 'ban' | 'pick'
}

export interface TeamStripProps {
  champSelect: UseChampSelectResult
  onOpenChange: (open: boolean) => void
  // An ally's trade button: ask for their champion, or take back the request waiting on them
  onTrade: (trade: ChampSelectTrade) => void
  open: boolean
}

export interface ChampionTradeModalProps {
  // The ally's trade the player tapped, until they confirm or cancel it
  askedTradeId: number | null
  champSelect: UseChampSelectResult
  onAskedChange: (tradeId: number | null) => void
}

export interface AssignedPositionsProps {
  localCellId: number | null
  mapUrl: string | undefined
  members: readonly ChampSelectMember[]
  open: boolean
}

export interface SkinPanelProps {
  champSelect: UseChampSelectResult
}

export interface ChromaPickerProps {
  onPick: (skinId: number) => void
  // The skin in the carousel's middle
  skin: ChampionSkin
  // The picked skin or chroma
  value: number
}

export interface SkinCarouselProps {
  label: string
  onPick: (skinId: number) => void
  skins: readonly ChampionSkin[]
  value: number
}

export interface BanIntentModalProps {
  // Null when the champion is the player's own declared pick
  allyName: string | null
  onBan: () => void
  onOpenChange: (open: boolean) => void
  open: boolean
}
