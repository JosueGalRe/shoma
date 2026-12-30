import type { ConnectView } from '@/features/connect/connect-types'
import type { QuickPlayPart } from '@/features/lobby/utils/quick-play-slots'

export type SlotKey = 'first' | 'second'

export type AppScreen =
  | { screen: 'connect'; view?: ConnectView }
  | { screen: 'lobby' }
  | { screen: 'create-lobby' }
  | { screen: 'select-position'; slot: SlotKey }
  | { screen: 'quick-play'; option: 0 | 1; part: QuickPlayPart; slot: SlotKey }
  | { screen: 'champ-select' }

export type ConnectedScreenName = Exclude<AppScreen['screen'], 'connect'>
export type ConnectedGameflowRoute = '/connected/lobby' | '/connected/champ-select'
export type SocialHistoryLevel = 0 | 1 | 2

export interface NavigationHistoryState {
  shomaNav: true
  index: number
  screen: AppScreen
  socialLevel: SocialHistoryLevel
}

export interface NavigationState {
  historyIndex: number
  historySocialLevel: SocialHistoryLevel
  pairingCode: string | undefined
  screen: AppScreen
}

export interface NavigationTransitionOptions {
  stripCode?: boolean
  transition?: boolean
}

export interface NavigationActions {
  clearPairingCode: () => void
  goBack: (fallback?: AppScreen) => void
  pushScreen: (next: AppScreen, options?: Pick<NavigationTransitionOptions, 'transition'>) => void
  replaceScreen: (next: AppScreen, options?: NavigationTransitionOptions) => void
  setSocialListLevel: (listLevel: 0 | 1) => void
  setSocialWaiting: (waiting: boolean) => void
  syncSocialHistory: (targetLevel: SocialHistoryLevel) => void
}

export type NavigationStore = NavigationState & NavigationActions

export function isConnectedScreen(screen: AppScreen): boolean {
  return screen.screen !== 'connect'
}

export function screenToPath(screen: AppScreen): string {
  switch (screen.screen) {
    case 'connect': {
      return '/'
    }

    case 'lobby': {
      return '/connected/lobby'
    }

    case 'create-lobby': {
      return '/connected/create-lobby'
    }

    case 'select-position': {
      return '/connected/select-position'
    }

    case 'quick-play': {
      return '/connected/quick-play'
    }

    case 'champ-select': {
      return '/connected/champ-select'
    }

    default: {
      return '/'
    }
  }
}

export function pathToScreen(pathname: string): AppScreen {
  switch (pathname) {
    case '/connected/champ-select': {
      return { screen: 'champ-select' }
    }

    case '/connected/create-lobby': {
      return { screen: 'create-lobby' }
    }

    case '/connected/select-position': {
      return { screen: 'select-position', slot: 'first' }
    }

    case '/connected/quick-play': {
      return { option: 0, part: 'champion', screen: 'quick-play', slot: 'first' }
    }

    case '/connected/lobby':
    case '/connected': {
      return { screen: 'lobby' }
    }

    default: {
      return { screen: 'connect' }
    }
  }
}

export function areScreensEqual(left: AppScreen, right: AppScreen): boolean {
  if (left.screen !== right.screen) {
    return false
  }

  switch (left.screen) {
    case 'connect': {
      return right.screen === 'connect' && left.view === right.view
    }

    case 'select-position': {
      return right.screen === 'select-position' && left.slot === right.slot
    }

    case 'quick-play': {
      return (
        right.screen === 'quick-play' && left.option === right.option && left.part === right.part && left.slot === right.slot
      )
    }

    case 'lobby':
    case 'create-lobby':
    case 'champ-select': {
      return true
    }

    default: {
      return false
    }
  }
}
