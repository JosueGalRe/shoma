import { isSupportedLanguage, type LanguagePriority } from '@/i18n/locales'
import { isRecord } from '@/lib/type-guards'

import { createPersistedStore } from './create-persisted-store'

import type { LanguageCode } from '@/i18n/i18n-types'

export type SettingsTheme = 'light' | 'dark' | 'system'

// The friend list's options live in the client (/lol-chat/v1/settings), not here
export interface SettingsStoreState {
  // Picked manually in Settings; null uses automatic resolution according to `languagePriority`.
  language: LanguageCode | null
  // Automatic resolution order when `language` is null: League client first (default) or browser first.
  languagePriority: LanguagePriority
  // Last supported language observed from the League client so Automatic (client-first) boots without an English flash.
  lastClientLanguage: LanguageCode | null
  // Persisted "Don't show again" opt-out for the discreet client-language mismatch toast.
  suppressClientLanguagePrompt: boolean
  theme: SettingsTheme
}

export interface SettingsStoreActions {
  setLanguage: (language: LanguageCode | null) => void
  setLanguagePriority: (priority: LanguagePriority) => void
  setLastClientLanguage: (language: LanguageCode | null) => void
  setSuppressClientLanguagePrompt: (suppress: boolean) => void
  setTheme: (theme: SettingsTheme) => void
}

export type SettingsStore = SettingsStoreState & SettingsStoreActions

export const initialSettingsStoreState: SettingsStoreState = {
  language: null,
  languagePriority: 'client-first',
  lastClientLanguage: null,
  suppressClientLanguagePrompt: false,
  theme: 'system',
}

function isLanguagePriority(value: unknown): value is LanguagePriority {
  return value === 'client-first' || value === 'browser-first'
}

function migrateSettingsStore(persistedState: unknown): Partial<SettingsStoreState> {
  const state = isRecord(persistedState) ? persistedState : undefined

  return {
    language: isSupportedLanguage(state?.language) ? state.language : null,
    languagePriority: isLanguagePriority(state?.languagePriority)
      ? state.languagePriority
      : initialSettingsStoreState.languagePriority,
    lastClientLanguage: isSupportedLanguage(state?.lastClientLanguage) ? state.lastClientLanguage : null,
    suppressClientLanguagePrompt:
      typeof state?.suppressClientLanguagePrompt === 'boolean'
        ? state.suppressClientLanguagePrompt
        : initialSettingsStoreState.suppressClientLanguagePrompt,
    theme:
      state?.theme === 'light' || state?.theme === 'dark' || state?.theme === 'system'
        ? state.theme
        : initialSettingsStoreState.theme,
  }
}

export const useSettingsStore = createPersistedStore<SettingsStore>(
  (set) => {
    return {
      ...initialSettingsStoreState,
      setLanguage(language) {
        set({ language })
      },
      setLanguagePriority(languagePriority) {
        set({ languagePriority })
      },
      setLastClientLanguage(lastClientLanguage) {
        set({ lastClientLanguage })
      },
      setSuppressClientLanguagePrompt(suppressClientLanguagePrompt) {
        set({ suppressClientLanguagePrompt })
      },
      setTheme(theme) {
        set({ theme })
      },
    }
  },
  {
    migrate: migrateSettingsStore,
    name: 'shoma:settings',
    partialize: (state) => {
      return {
        language: state.language,
        languagePriority: state.languagePriority,
        lastClientLanguage: state.lastClientLanguage,
        suppressClientLanguagePrompt: state.suppressClientLanguagePrompt,
        theme: state.theme,
      }
    },
    storage: 'localStorage',
    version: 4,
  },
)
