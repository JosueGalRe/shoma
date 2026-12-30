import { createEffect } from 'solid-js'

import { pathToScreen, screenToPath, useNavigationStore } from '@/core/navigation'
import { isFatalRelayClientState, RelayClientState } from '@/core/relay/relay-client'
import { useSharedRelayClient } from '@/core/relay/use-relay-client'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useRelayStore } from '@/core/state/relay-store'
import { getConnectionErrorKey } from '@/features/connect/connect-utils'
import { clearPersistedReturnUrl, readPersistedReturnUrl } from '@/lib/session-utils'

import type { ReconnectErrorKey } from './reconnect-utils-types'

export const DEFAULT_CONNECTED_PATH = '/connected/lobby'

export const DEV_ROUTES_THAT_SKIP_RECONNECT_REDIRECT = ['/prototype-header', '/prototype'] as const

export function isReconnectDevRoute(pathname: string): boolean {
  return DEV_ROUTES_THAT_SKIP_RECONNECT_REDIRECT.some((path) => {
    return pathname.startsWith(path)
  })
}

export function getReconnectErrorKey(clientState: RelayClientState): ReconnectErrorKey | null {
  if (
    clientState === RelayClientState.CONNECTED ||
    clientState === RelayClientState.DISCONNECTED ||
    clientState === RelayClientState.CONNECTING ||
    clientState === RelayClientState.HANDSHAKING
  ) {
    return null
  }

  return getConnectionErrorKey(clientState)
}

export function useGlobalSessionReconnect(): void {
  const navigation = useNavigationStore()
  const relay = useRelayStore()
  const { state: clientState } = useSharedRelayClient()
  const transport = useSharedLCUTransport()
  let didRedirect = false
  let lastClientState: RelayClientState | null = null

  // Conduit's notice comes just before the relay drops, so the loss reads as the client closing, not the PC
  createEffect(transport, (activeTransport) => {
    if (!activeTransport) {
      return undefined
    }

    return activeTransport.onClientClosed(() => {
      relay.lose('client-closed')
    })
  })

  createEffect(
    () => {
      return {
        clientState: clientState(),
        isDevRoute: isReconnectDevRoute(screenToPath(navigation.screen)),
      }
    },
    ({ clientState: currentClientState, isDevRoute }) => {
      const { status } = useRelayStore.getState()
      const isNewClientState = lastClientState !== currentClientState

      lastClientState = currentClientState

      if (currentClientState === RelayClientState.CONNECTED) {
        // Conduit's notice loses the session while its socket is still up; only connecting again brings it back
        if (status === 'lost' && !isNewClientState) {
          return
        }

        relay.setConnected()

        if (didRedirect || isDevRoute) {
          return
        }

        didRedirect = true

        const nextPath = readPersistedReturnUrl() ?? DEFAULT_CONNECTED_PATH

        clearPersistedReturnUrl()
        navigation.replaceScreen(pathToScreen(nextPath))

        return
      }

      const errorKey = getReconnectErrorKey(currentClientState)

      // A session that drops stays while its client tries again; only a refusal for good ends it
      if (status === 'connected' || status === 'lost') {
        if (!isFatalRelayClientState(currentClientState)) {
          if (status === 'connected') {
            relay.lose('pc')
          }

          return
        }

        didRedirect = false
        relay.disconnect()
        relay.setError(errorKey)
        navigation.replaceScreen({ screen: 'connect' }, { stripCode: true })

        return
      }

      if (errorKey) {
        didRedirect = false
        relay.disconnect()
        relay.setError(errorKey)
      }
    },
  )
}
