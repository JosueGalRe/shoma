import { createSolidStore } from '@/core/state/create-solid-store'
import { useRelayStore } from '@/core/state/relay-store'

// An edit, by identity: the same text written again is another one
export interface ChatDraft {
  text: string
}

interface ChatDraftsStore {
  clearDrafts: () => void
  // The sent draft goes, unless its chat's field was edited since
  clearSentDraft: (key: string, sent: ChatDraft) => void
  // What's written and not sent in each chat, by the player's puuid and who it's with
  drafts: ReadonlyMap<string, ChatDraft>
  setDraft: (key: string, text: string) => void
}

// Only in memory: closing Social, a chat or a panel keeps the drafts, a reload doesn't
export const useChatDraftsStore = createSolidStore<ChatDraftsStore>((set, get) => {
  return {
    clearDrafts() {
      set({ drafts: new Map() })
    },
    clearSentDraft(key, sent) {
      if (get().drafts.get(key) === sent) {
        get().setDraft(key, '')
      }
    },
    drafts: new Map(),
    setDraft(key, text) {
      const drafts = new Map(get().drafts)

      if (text === '') {
        drafts.delete(key)
      } else {
        drafts.set(key, { text })
      }

      set({ drafts })
    },
  }
})

// They end with the session. A lost one stays, and so do they
useRelayStore.subscribe((state, previous) => {
  if (state.code !== previous.code || state.status === 'disconnected' || state.status === 'error') {
    useChatDraftsStore.getState().clearDrafts()
  }
})
