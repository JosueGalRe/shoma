import { createSolidStore } from './create-solid-store'

// The chat Social has open, by the friend's id or the team's conversation id; who it's with stays while it slides away
export interface OpenChat {
  id: string | null
  kind: 'clash' | 'friend'
  open: boolean
}

export interface UiStoreState {
  isLobbyInviteOverlayOpen: boolean
  // The connection lost notice was closed: the app waits, disconnected, until the session is back
  isLossDismissed: boolean
  isSettingsOpen: boolean
  isSocialOpen: boolean
  openChat: OpenChat
}

export interface UiStoreActions {
  setLobbyInviteOverlayOpen: (open: boolean) => void
  setLossDismissed: (dismissed: boolean) => void
  setOpenChat: (chat: OpenChat) => void
  setSettingsOpen: (open: boolean) => void
  setSocialOpen: (open: boolean) => void
}

export type UiStore = UiStoreState & UiStoreActions

type UiStoreSelector<T> = (state: UiStore) => T

export const initialUiStoreState: UiStoreState = {
  isLobbyInviteOverlayOpen: false,
  isLossDismissed: false,
  isSettingsOpen: false,
  isSocialOpen: false,
  openChat: { id: null, kind: 'friend', open: false },
}

export function selectIsLobbyInviteOverlayOpen(state: UiStore): boolean {
  return state.isLobbyInviteOverlayOpen
}

export function selectIsLossDismissed(state: UiStore): boolean {
  return state.isLossDismissed
}

export function selectIsSettingsOpen(state: UiStore): boolean {
  return state.isSettingsOpen
}

export function selectIsSocialOpen(state: UiStore): boolean {
  return state.isSocialOpen
}

export function selectIsChatOpen(state: UiStore): boolean {
  return state.openChat.open
}

export function selectOpenChat(state: UiStore): OpenChat {
  return state.openChat
}

export function selectSetOpenChat(state: UiStore): UiStoreActions['setOpenChat'] {
  return state.setOpenChat
}

export function selectSetLobbyInviteOverlayOpen(state: UiStore): UiStoreActions['setLobbyInviteOverlayOpen'] {
  return state.setLobbyInviteOverlayOpen
}

export function selectSetLossDismissed(state: UiStore): UiStoreActions['setLossDismissed'] {
  return state.setLossDismissed
}

export function selectSetSettingsOpen(state: UiStore): UiStoreActions['setSettingsOpen'] {
  return state.setSettingsOpen
}

export function selectSetSocialOpen(state: UiStore): UiStoreActions['setSocialOpen'] {
  return state.setSocialOpen
}

export const uiStoreSelectors = {
  isChatOpen: selectIsChatOpen,
  isLobbyInviteOverlayOpen: selectIsLobbyInviteOverlayOpen,
  isLossDismissed: selectIsLossDismissed,
  isSettingsOpen: selectIsSettingsOpen,
  isSocialOpen: selectIsSocialOpen,
  openChat: selectOpenChat,
  setLobbyInviteOverlayOpen: selectSetLobbyInviteOverlayOpen,
  setLossDismissed: selectSetLossDismissed,
  setOpenChat: selectSetOpenChat,
  setSettingsOpen: selectSetSettingsOpen,
  setSocialOpen: selectSetSocialOpen,
} satisfies Record<string, UiStoreSelector<unknown>>

export const useUiStore = createSolidStore<UiStore>((set) => {
  return {
    ...initialUiStoreState,
    setLobbyInviteOverlayOpen(open) {
      set({ isLobbyInviteOverlayOpen: open })
    },
    setLossDismissed(dismissed) {
      set({ isLossDismissed: dismissed })
    },
    setOpenChat(chat) {
      set({ openChat: chat })
    },
    setSettingsOpen(open) {
      set({ isSettingsOpen: open })
    },
    setSocialOpen(open) {
      set({ isSocialOpen: open })
    },
  }
})
