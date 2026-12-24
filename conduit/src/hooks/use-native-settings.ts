import { useEffect } from 'react'

import { invoke } from '@tauri-apps/api/core'
import { emit, listen } from '@tauri-apps/api/event'

import { followNativeSettings } from './use-native-settings-utils'

import type { UpdateCheck } from '../app-types'
import type { UpdateCheckOptions } from './use-updater-utils'

interface NativeSettingsOptions {
  checkUpdate: (options: UpdateCheckOptions) => Promise<UpdateCheck | null>
  setLanguage: (language: string) => void
  showUpdate: () => Promise<void>
}

/** Answers the settings of the native window (`--nsh`). The three functions must be stable. */
export function useNativeSettings({ checkUpdate, setLanguage, showUpdate }: NativeSettingsOptions) {
  useEffect(() => {
    let mounted = true
    let stop: (() => void) | undefined

    followNativeSettings({ checkUpdate, emit, listen, setLanguage, showUpdate })
      .then((unlisten) => {
        if (mounted) {
          stop = unlisten

          return invoke('webview_listening', { events: ['set-language', 'check-update'] })
        }

        unlisten()

        return null
      })
      .catch((error) => {
        console.error('failed to follow the native settings:', error)
      })

    return () => {
      mounted = false
      stop?.()
    }
  }, [checkUpdate, setLanguage, showUpdate])
}
