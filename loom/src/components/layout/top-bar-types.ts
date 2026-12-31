import type { JSX } from '@solidjs/web'

export interface TopBarProps {
  // Greys out the back arrow, as the lobby does while searching
  backDisabled?: boolean
  onBack?: () => void
  // Overrides the default settings sheet trigger when a screen manages its own action
  onOpenSettings?: () => void
  // Defaults to true so settings stay reachable across connected screens; set false to hide the gear
  showSettings?: boolean
  // Beside the back arrow: the screen's title, as the lobby's mode, or the dashboard's logo. Only the dashboard shows
  // The logo, so the other screens keep its row's room
  title?: JSX.Element
}
