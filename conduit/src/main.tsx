import { StrictMode } from 'react'

import { invoke } from '@tauri-apps/api/core'
import ReactDOM from 'react-dom/client'

import App from './app'
import { APP_NAME } from './hooks/use-i18n-utils'
import { chooseRoot } from './main-utils'
import NativeSettings from './native-settings'
import { sharePreferences } from './preferences'

export { APP_NAME }

async function mountApp() {
  if (typeof document === 'undefined') {
    return
  }

  const root = document.getElementById('app')

  if (!root) {
    return
  }

  const Root = await chooseRoot(
    () => {
      return invoke<boolean>('check_native')
    },
    { native: NativeSettings, webview: App },
  )

  if (Root === App) {
    // Before anything reads them: something may have been chosen in the native window
    await sharePreferences()
  }

  ReactDOM.createRoot(root).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  )
}

void mountApp()
