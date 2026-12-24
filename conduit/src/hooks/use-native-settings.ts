import { useEffect } from 'react'

import { invoke } from '@tauri-apps/api/core'
import { emit, listen } from '@tauri-apps/api/event'

import { followNativeSettings, NATIVE_SETTINGS_EVENTS } from './use-native-settings-utils'

/** Keeps the settings of the native window (`--nsh`), which draws them. `setLanguage` must be stable. */
export function useNativeSettings(setLanguage: (language: string) => void) {
  useEffect(() => {
    let mounted = true
    let stop: (() => void) | undefined

    followNativeSettings({ emit, listen, setLanguage, storage: localStorage })
      .then((unlisten) => {
        if (mounted) {
          stop = unlisten

          return invoke('webview_listening', { events: NATIVE_SETTINGS_EVENTS })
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
  }, [setLanguage])
}
