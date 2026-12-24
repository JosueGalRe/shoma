import { invoke } from '@tauri-apps/api/core'

import { createPreferences, type Preferences } from './preferences-utils'

export const { choosePreference, readPreference, sharePreferences } = createPreferences({
  importAll: (webview) => {
    return invoke<Preferences>('import_preferences', { webview })
  },
  storage: () => {
    return localStorage
  },
})
