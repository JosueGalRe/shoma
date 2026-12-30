import { createEffect, createMemo, createSignal } from 'solid-js'

import { MobileOpcode } from '@shoma/protocol-contract'

import { useNavigationStore } from '@/core/navigation'
import { RelayClientState } from '@/core/relay/relay-client'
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

  // External system sync: bridges external Relay client lifecycle events into navigation, notification permission, and connection errors.
  createEffect(
    () => {
      return {
        activeClient: client(),
        currentClientState: clientState(),
      }
    },
    ({ activeClient, currentClientState }) => {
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

        // Only tear down an attempt that actually started; initial DISCONNECTED before RelayClient mounts must not wipe auto-resume
        if (hadActiveConnection && useRelayStore.getState().status !== 'idle') {
          relay.disconnect()
        }
      } else {
        const connectionError = getConnectionErrorKey(currentClientState)

        if (connectionError) {
          const failedCode = pendingRecentSessionCode

          pendingRecentSessionCode = null
          relay.disconnect()
          relay.setError(connectionError)

          if (
            failedCode &&
            (currentClientState === RelayClientState.FAILED_INVALID_CODE ||
              currentClientState === RelayClientState.FAILED_SESSION_EXPIRED)
          ) {
            removeRecentSession(failedCode)
          }
        }
      }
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
