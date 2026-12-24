import { useEffect } from 'react'

import { emit } from '@tauri-apps/api/event'

import { useI18n } from './hooks/use-i18n'
import { useNativeSettings } from './hooks/use-native-settings'

/** All that the hidden webview runs with `--nsh`: it keeps the preferences, and has neither the code nor its QR */
export default function NativeSettings() {
  const { language, setLanguage } = useI18n()

  useNativeSettings(setLanguage)

  // The native window speaks the language chosen here
  useEffect(() => {
    emit('language-changed', language).catch((error) => {
      console.error('failed to share the language:', error)
    })
  }, [language])

  return null
}
