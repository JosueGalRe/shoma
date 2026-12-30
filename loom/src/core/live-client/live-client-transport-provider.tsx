import type { JSX } from '@solidjs/web'
import { createMemo, onCleanup, useContext } from 'solid-js'

import { RelayClientContext } from '@/core/relay/relay-client-context'

import { LiveClientTransport, LiveClientTransportContext } from './live-client-transport'

interface LiveClientTransportProviderProps {
  children?: JSX.Element
}

export function LiveClientTransportProvider(props: LiveClientTransportProviderProps) {
  const relayContext = useContext(RelayClientContext)

  const transport = createMemo(() => {
    const relayClient = relayContext?.client() ?? null

    if (!relayClient) {
      return null
    }

    const instance = new LiveClientTransport(relayClient)

    onCleanup(() => {
      instance.close()
    })

    return instance
  })

  return <LiveClientTransportContext value={{ transport }}>{props.children}</LiveClientTransportContext>
}
