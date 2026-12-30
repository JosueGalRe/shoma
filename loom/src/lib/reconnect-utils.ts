import { createEffect, untrack } from 'solid-js'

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
  const { client } = useSharedRelayClient()
  const transport = useSharedLCUTransport()

  // Conduit's notice comes just before the relay drops, so the loss reads as the client closing, not the PC
  createEffect(transport, (activeTransport) => {
    if (!activeTransport) {
      return undefined
    }

    return activeTransport.onClientClosed(() => {
      relay.lose('client-closed')
    })
  })

  function handleClientState(currentClientState: RelayClientState): void {
    const { status } = useRelayStore.getState()

    if (currentClientState === RelayClientState.CONNECTED) {
      relay.setConnected()

      if (status !== 'connecting' || isReconnectDevRoute(screenToPath(useNavigationStore.getState().screen))) {
        return
      }

      const nextPath = readPersistedReturnUrl() ?? DEFAULT_CONNECTED_PATH

      clearPersistedReturnUrl()
      navigation.replaceScreen(pathToScreen(nextPath), { stripCode: true })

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

      relay.disconnect()
      relay.setError(errorKey)
      navigation.replaceScreen({ screen: 'connect' }, { stripCode: true })

      return
    }

    if (status === 'connecting' && (errorKey || currentClientState === RelayClientState.DISCONNECTED)) {
      relay.disconnect()
      relay.setError(errorKey)
    }
  }

  createEffect(client, (activeClient) => {
    if (!activeClient) {
      return undefined
    }

    if (activeClient.state !== RelayClientState.DISCONNECTED && activeClient.state !== RelayClientState.CONNECTING) {
      handleClientState(activeClient.state)
    }

    return activeClient.onStateChange((state) => {
      // Switching codes closes the previous socket before its subscription is disposed.
      if (untrack(client) === activeClient) {
        handleClientState(state)
      }
    })
  })
}
