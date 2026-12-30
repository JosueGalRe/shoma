import { createEffect, createMemo, createSignal } from 'solid-js'

import { MobileOpcode } from '@shoma/protocol-contract'

import { useNavigationStore } from '@/core/navigation'
import { type RelayClient, RelayClientState } from '@/core/relay/relay-client'
import { useSharedRelayClient } from '@/core/relay/use-relay-client'
import { useRelayStore } from '@/core/state/relay-store'
import { forgetConnectionCode } from '@/core/state/session-store'
import { requestNotificationPermission } from '@/features/notifications/notification-manager'

import { getConnectionErrorKey, isCompleteConnectCode, readDeviceNameFrame } from '../connect-utils'
import {
  addRecentSession,
  removeRecentSession,
  setRecentSessionDeviceName,
  useRecentSessionsStore,
} from '../recent-sessions-store'

function handleRemoveRecent(recentCode: string): void {
  removeRecentSession(recentCode)
  forgetConnectionCode(recentCode)
}

function hasStateSubscription(
  candidate: RelayClient | null,
): candidate is RelayClient & { onStateChange: (listener: (state: RelayClientState) => void) => () => void } {
  return candidate !== null && typeof candidate.onStateChange === 'function'
}

export function useConnectionFlow() {
  const navigation = useNavigationStore()
  const relay = useRelayStore()
  const recentSessionsStore = useRecentSessionsStore()
  const { client, state: clientState } = useSharedRelayClient()

  let hasRequestedNotificationPermission = false
  let pendingRecentSessionCode: string | null = null

  const initialPairingCode = useNavigationStore.getState().pairingCode
  const [formCode, setFormCode] = createSignal(
    initialPairingCode && isCompleteConnectCode(initialPairingCode) ? initialPairingCode : '',
  )

  // A code that arrives in the URL (a link from Conduit) fills the form
  createEffect(
    () => {
      return navigation.pairingCode
    },
    (pairingCode) => {
      if (pairingCode && isCompleteConnectCode(pairingCode)) {
        setFormCode(pairingCode)
      }
    },
    { defer: true },
  )

  function finishPairing(activeClient: RelayClient | null, currentClientState: RelayClientState): boolean {
    if (currentClientState !== RelayClientState.CONNECTED && !getConnectionErrorKey(currentClientState)) {
      return false
    }

    const code = pendingRecentSessionCode

    pendingRecentSessionCode = null

    if (currentClientState === RelayClientState.CONNECTED) {
      if (code) {
        addRecentSession(code)

        if (activeClient) {
          const unsubscribe = activeClient.onData((payload) => {
            const deviceName = readDeviceNameFrame(payload)

            if (!deviceName) {
              return
            }

            setRecentSessionDeviceName(code, deviceName)
            unsubscribe()
          })

          void activeClient.send(JSON.stringify([MobileOpcode.VERSION])).catch(() => {
            unsubscribe()
          })
        }
      }

      if (!hasRequestedNotificationPermission) {
        hasRequestedNotificationPermission = true
        void requestNotificationPermission()
      }
    } else if (
      code &&
      (currentClientState === RelayClientState.FAILED_INVALID_CODE ||
        currentClientState === RelayClientState.FAILED_SESSION_EXPIRED)
    ) {
      removeRecentSession(code)
    }

    return true
  }

  // The form records the pairing once. Recovery belongs to useGlobalSessionReconnect, even before this screen unmounts.
  createEffect(
    () => {
      const activeClient = client()

      if (hasStateSubscription(activeClient)) {
        return { activeClient, fallbackState: null, subscribable: true }
      }

      return { activeClient, fallbackState: clientState(), subscribable: false }
    },
    ({ activeClient, fallbackState, subscribable }) => {
      if (subscribable && activeClient) {
        if (finishPairing(activeClient, activeClient.state)) {
          return undefined
        }

        const unsubscribe = activeClient.onStateChange((nextState) => {
          if (finishPairing(activeClient, nextState)) {
            unsubscribe()
          }
        })

        return unsubscribe
      }

      if (fallbackState !== null) {
        finishPairing(activeClient, fallbackState)
      }

      return undefined
    },
  )

  const handleConnect = (newCode: string) => {
    if (!isCompleteConnectCode(newCode)) {
      relay.setError('connection.errors.invalidCode')

      return
    }

    relay.setError(null)
    pendingRecentSessionCode = newCode
    relay.connect(newCode)
  }

  // From a recent session or a QR: the form keeps the code, to try it again
  const handleFillAndConnect = (nextCode: string) => {
    setFormCode(nextCode)
    handleConnect(nextCode)
  }

  const handleCancel = () => {
    if (useRelayStore.getState().status !== 'connecting') {
      return
    }

    pendingRecentSessionCode = null
    relay.disconnect()
    relay.setError(null)
  }

  const error = createMemo(() => {
    return relay.error
  })

  const recentSessions = createMemo(() => {
    return recentSessionsStore.recentSessions
  })

  const status = createMemo(() => {
    return relay.status
  })

  return {
    clientState,
    code: formCode,
    error,
    fillAndConnect: handleFillAndConnect,
    handleCancel,
    handleConnect,
    onRemoveRecent: handleRemoveRecent,
    recentSessions,
    setCode: setFormCode,
    status,
  }
}
