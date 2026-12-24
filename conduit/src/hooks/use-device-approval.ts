import { useCallback, useEffect, useState } from 'react'

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import { addApproval, removeApproval } from './use-device-approval-utils'

import type { DeviceApprovalRequest } from '../app-types'

export function useDeviceApproval() {
  const [approvals, setApprovals] = useState<DeviceApprovalRequest[]>([])

  const resolveApproval = useCallback((approvalId: string) => {
    setApprovals((current) => {
      return removeApproval(current, approvalId)
    })
  }, [])

  useEffect(() => {
    let mounted = true
    const unlisteners: (() => void)[] = []

    Promise.all([
      listen<DeviceApprovalRequest>('device-approval-requested', (event) => {
        setApprovals((current) => {
          return addApproval(current, event.payload)
        })
      }),
      listen<string>('device-approval-expired', (event) => {
        resolveApproval(event.payload)
      }),
    ])
      .then((listeners) => {
        if (!mounted) {
          for (const unlisten of listeners) {
            unlisten()
          }

          return null
        }

        unlisteners.push(...listeners)

        return invoke('webview_listening', { events: ['device-approval-requested', 'device-approval-expired'] })
      })
      .catch((error) => {
        return console.error('failed to listen for device approval events', error)
      })

    return () => {
      mounted = false

      for (const unlisten of unlisteners) {
        unlisten()
      }
    }
  }, [resolveApproval])

  return { approvals, resolveApproval }
}
