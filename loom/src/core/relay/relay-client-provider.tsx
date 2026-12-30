import { createMemo } from 'solid-js'

import { useRelayClient } from '@/core/relay/hooks'
import { createLCUTransport } from '@/core/relay/lcu-transport'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useRelayStore } from '@/core/state/relay-store'

import type { RelayClientProviderProps } from '@/core/relay/relay-client-provider-types'

export function RelayClientProvider(props: RelayClientProviderProps) {
  const relay = useRelayStore()

  const { client, state } = useRelayClient(() => {
    // A lost session keeps its client, which tries again on its own
    const shouldConnect = relay.status === 'connecting' || relay.status === 'connected' || relay.status === 'lost'

    return {
      code: relay.code,
      enabled: shouldConnect && relay.code.length > 0,
    }
  })

  // One transport per client: it resubscribes its observers when the client comes back
  const transport = createMemo(() => {
    const activeClient = client()

    return activeClient ? createLCUTransport(activeClient) : null
  })

  return <RelayClientContext value={{ client, state, transport }}>{props.children}</RelayClientContext>
}
