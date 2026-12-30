import { type Accessor, useContext } from 'solid-js'

import { RelayClientContext } from '@/core/relay/relay-client-context'

import type { LcuTransport } from '@/core/relay/lcu-transport'

export function useSharedLCUTransport(): Accessor<LcuTransport | null> {
  const context = useContext(RelayClientContext)

  if (!context) {
    throw new Error('useSharedLCUTransport must be used within a RelayClientProvider')
  }

  return context.transport
}
