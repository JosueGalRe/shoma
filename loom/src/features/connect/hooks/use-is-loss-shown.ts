import { relayStoreSelectors, useRelayStore } from '@/core/state/relay-store'
import { uiStoreSelectors, useUiStore } from '@/core/state/ui-store'

// The connection lost notice is up, over everything else, until it's closed or the session is back
export function useIsLossShown(): boolean {
  const isLost = useRelayStore(relayStoreSelectors.status) === 'lost'
  const isDismissed = useUiStore(uiStoreSelectors.isLossDismissed)

  return isLost && !isDismissed
}
