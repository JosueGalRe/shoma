import { useEffect, useMemo, useState } from 'react'

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { check } from '@tauri-apps/plugin-updater'

import { updateChecker } from './use-updater-utils'

import type { UpdateInfo } from '../app-types'

export function useUpdater() {
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)

  const handleCheckUpdate = useMemo(() => {
    return updateChecker({ check, onChecking: setIsCheckingUpdate, onUpdate: setUpdateInfo })
  }, [])

  const dismissUpdate = (version: string) => {
    localStorage.setItem('conduit-dismissed-version', version)
    setUpdateInfo(null)
  }

  useEffect(() => {
    let mounted = true
    let unlisten: (() => void) | undefined

    listen<UpdateInfo>('conduit://update-available', (event) => {
      const dismissed = localStorage.getItem('conduit-dismissed-version')

      if (dismissed === event.payload.version) {
        return
      }

      setUpdateInfo({
        date: event.payload.date,
        notes: event.payload.notes,
        version: event.payload.version,
      })
    })
      .then((cleanup) => {
        if (mounted) {
          unlisten = cleanup

          return invoke('webview_listening', { events: ['conduit://update-available'] })
        }

        cleanup()

        return null
      })
      .catch((error) => {
        return console.error('failed to listen for updater events', error)
      })

    return () => {
      mounted = false
      unlisten?.()
    }
  }, [])

  return { dismissUpdate, handleCheckUpdate, isCheckingUpdate, updateInfo }
}
