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
  let sawActiveConnection = false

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

  function handleClientState(activeClient: RelayClient | null, currentClientState: RelayClientState): void {
    if (activeClient !== null || currentClientState !== RelayClientState.DISCONNECTED) {
      sawActiveConnection = true
    }

    if (currentClientState === RelayClientState.CONNECTED) {
      relay.setConnected()

      const connectedCode = pendingRecentSessionCode

      pendingRecentSessionCode = null

      if (connectedCode) {
        addRecentSession(connectedCode)

        if (activeClient) {
          const unsubscribe = activeClient.onData((payload) => {
            const deviceName = readDeviceNameFrame(payload)

            if (!deviceName) {
              return
            }

            setRecentSessionDeviceName(connectedCode, deviceName)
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

      navigation.clearPairingCode()
      navigation.replaceScreen({ screen: 'lobby' })
    } else if (currentClientState === RelayClientState.DISCONNECTED) {
      const hadActiveConnection = sawActiveConnection

      sawActiveConnection = false
      pendingRecentSessionCode = null

      const currentStatus = useRelayStore.getState().status

      // Only tear down an attempt that actually started; initial DISCONNECTED or an already-settled failure must not overwrite state
      if (hadActiveConnection && currentStatus !== 'idle' && currentStatus !== 'disconnected' && currentStatus !== 'error') {
        relay.disconnect()
      }
    } else {
      const connectionError = getConnectionErrorKey(currentClientState)

      if (connectionError) {
        const failedCode = pendingRecentSessionCode
        const currentRelay = useRelayStore.getState()

        pendingRecentSessionCode = null

        if (currentRelay.status !== 'error' || currentRelay.error !== connectionError) {
          relay.disconnect()
          relay.setError(connectionError)
        }

        if (
          failedCode &&
          (currentClientState === RelayClientState.FAILED_INVALID_CODE ||
            currentClientState === RelayClientState.FAILED_SESSION_EXPIRED)
        ) {
          removeRecentSession(failedCode)
        }
      }
    }
  }

  // External system sync: subscribe directly to live RelayClient socket events so writing relay.status never creates a
  // Feedback loop through useRelayClient. Fall back to clientState() when tests inject a state-only mock.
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
        sawActiveConnection = true

        if (activeClient.state !== RelayClientState.DISCONNECTED && activeClient.state !== RelayClientState.CONNECTING) {
          handleClientState(activeClient, activeClient.state)
        }

        return activeClient.onStateChange((nextState) => {
          handleClientState(activeClient, nextState)
        })
      }

      if (fallbackState !== null) {
        handleClientState(activeClient, fallbackState)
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
