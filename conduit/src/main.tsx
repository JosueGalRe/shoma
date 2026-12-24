import { StrictMode } from 'react'

import ReactDOM from 'react-dom/client'

import App from './app'
import { APP_NAME } from './hooks/use-i18n-utils'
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

  // Before anything reads them: something may have been chosen in the native window
  await sharePreferences()

  ReactDOM.createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

void mountApp()
