import { render } from '@solidjs/web'

import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'

import { LiveClientTransportProvider } from '@/core/live-client/live-client-transport-provider'
import { initNavigationHistory } from '@/core/navigation'
import { RelayClientProvider } from '@/core/relay/relay-client-provider'

import { App } from './app'
// eslint-disable-next-line import/no-unassigned-import -- @font-face rules of the new design system.
import '@shoma/ui/fonts.css'

// eslint-disable-next-line import/no-unassigned-import -- Initializes i18next before rendering.
import './i18n/config'
// eslint-disable-next-line import/no-unassigned-import -- Vite CSS entrypoint side effect.
import './styles.css'

// Images and videos are UI, not something to drag out; a listener because Firefox ignores -webkit-user-drag
document.addEventListener('dragstart', (event) => {
  if (event.target instanceof HTMLImageElement || event.target instanceof HTMLVideoElement) {
    event.preventDefault()
  }
})

initNavigationHistory()

const queryClient = new QueryClient()

if (import.meta.env.DEV) {
  void import('@/core/relay/lcu-mock-dev').then(({ mountLcuMockDev }) => {
    return mountLcuMockDev(queryClient)
  })

  // The simulated client (?sim) has to replace the relay socket before the first connection
  const { installSim } = await import('@/sim/install-sim')

  await installSim()
}

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Missing root element.')
}

render(() => {
  return (
    <QueryClientProvider client={queryClient}>
      <RelayClientProvider>
        <LiveClientTransportProvider>
          <App />
        </LiveClientTransportProvider>
      </RelayClientProvider>
    </QueryClientProvider>
  )
}, rootElement)
