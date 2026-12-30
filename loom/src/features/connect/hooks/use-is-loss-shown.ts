import { type Accessor, createMemo } from 'solid-js'

import { useRelayStore } from '@/core/state/relay-store'
import { useUiStore } from '@/core/state/ui-store'

// The connection lost notice is up, over everything else, until it's closed or the session is back
export function useIsLossShown(): Accessor<boolean> {
  const relay = useRelayStore()
  const ui = useUiStore()

  return createMemo(() => {
    return relay.status === 'lost' && !ui.isLossDismissed
  })
}
