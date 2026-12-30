import { render } from '@solidjs/web'

import { ToastProvider } from '@shoma/ui/toast'

import { UiKitPage } from './ui-kit-page'
// eslint-disable-next-line import/no-unassigned-import -- @font-face rules of the new design system.
import '@shoma/ui/fonts.css'

const rootElement = document.querySelector('#root')

if (rootElement) {
  render(() => {
    return (
      <ToastProvider closeLabel="Close">
        <UiKitPage />
      </ToastProvider>
    )
  }, rootElement)
}
