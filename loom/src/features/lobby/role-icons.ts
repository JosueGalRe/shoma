import type { LobbyRole } from './lobby-store'
import type { TranslationKey } from '@/i18n'
import type { IconName } from '@shoma/ui/icon'

export const ROLE_LABELS: Record<LobbyRole, TranslationKey> = {
  BOTTOM: 'lobby.roles.bottom',
  FILL: 'lobby.roles.fill',
  JUNGLE: 'lobby.roles.jungle',
  MIDDLE: 'lobby.roles.middle',
  TOP: 'lobby.roles.top',
  UNSELECTED: 'lobby.roles.unselected',
  UTILITY: 'lobby.roles.utility',
}

// Shortcut: FILL borrows the dashboard glyph, the Figma has no fill icon yet; swap it when Adriana draws one
export const ROLE_ICONS: Record<LobbyRole, IconName> = {
  BOTTOM: 'position-bottom',
  FILL: 'dashboard',
  JUNGLE: 'position-jungle',
  MIDDLE: 'position-middle',
  TOP: 'position-top',
  UNSELECTED: 'add',
  UTILITY: 'position-support',
}
