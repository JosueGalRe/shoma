import { type Accessor, createEffect, createMemo, createSignal } from 'solid-js'

import {
  RelayClient,
  type RelayClientOptions,
  RelayClientState,
  type RelayClientState as RelayClientStateValue,
} from '@/core/relay/relay-client'

export type UseRelayClientOptions = Omit<RelayClientOptions, 'onClose' | 'onData' | 'onOpen' | 'onStateChange'> & {
  enabled?: boolean
}

export interface UseRelayClientResult {
  client: Accessor<RelayClient | null>
  state: Accessor<RelayClientStateValue>
}

export function useRelayClient(options: Accessor<UseRelayClientOptions> | UseRelayClientOptions): UseRelayClientResult {
  const [state, setState] = createSignal<RelayClientStateValue>(RelayClientState.DISCONNECTED)
  const [client, setClient] = createSignal<RelayClient | null>(null)
  let currentClient: RelayClient | null = null

  let latestOptions: UseRelayClientOptions = typeof options === 'function' ? { code: '' } : options

  const connectionKey = createMemo(
    () => {
      const next = typeof options === 'function' ? options() : options

      latestOptions = next

      const isEnabled = next.enabled !== false && next.code.length > 0

      return { code: next.code, isEnabled }
    },
    {
      equals(previous, next) {
        return previous.code === next.code && previous.isEnabled === next.isEnabled
      },
    },
  )

  // External system sync: Relay client lifecycle (WebSocket connection). Disabling closes the last client in its
  // Cleanup, and readers observe disconnected meanwhile.
  createEffect(connectionKey, ({ code, isEnabled }) => {
    if (!isEnabled) {
      return undefined
    }

    const relayClient = new RelayClient({
      ...latestOptions,
      autoConnect: false,
      autoReconnect: true,
      code,
      onStateChange: setState,
    })

    currentClient = relayClient
    setClient(relayClient)
    relayClient.connect()

    return () => {
      relayClient.close()

      if (currentClient === relayClient) {
        currentClient = null
        setClient(null)
        setState(RelayClientState.DISCONNECTED)
      }
    }
  })

  return {
    client() {
      return connectionKey().isEnabled ? client() : null
    },
    state() {
      return connectionKey().isEnabled ? state() : RelayClientState.DISCONNECTED
    },
  }
}
