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
  let activeClient: RelayClient | null = null
  let setStateRef: ((next: RelayClientStateValue) => void) | null = null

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

  const client = createMemo<RelayClient | null>(() => {
    const { code, isEnabled } = connectionKey()

    if (!isEnabled) {
      return null
    }

    const relayClient = new RelayClient({
      ...latestOptions,
      autoConnect: false,
      autoReconnect: true,
      code,
      onStateChange(nextState) {
        if (activeClient === relayClient) {
          setStateRef?.(nextState)
        }
      },
    })

    return relayClient
  })

  // Derived from `client` so enabling/disabling transitions state in the same flush as the client memo.
  const [state, setState] = createSignal<RelayClientStateValue>(() => {
    return client() ? RelayClientState.CONNECTING : RelayClientState.DISCONNECTED
  })

  setStateRef = setState

  // External system sync: Relay client lifecycle (WebSocket connection).
  createEffect(client, (relayClient) => {
    if (!relayClient) {
      activeClient = null

      return undefined
    }

    activeClient = relayClient
    relayClient.connect()

    return () => {
      if (activeClient === relayClient) {
        activeClient = null
      }

      relayClient.close()
    }
  })

  return {
    client,
    state,
  }
}
