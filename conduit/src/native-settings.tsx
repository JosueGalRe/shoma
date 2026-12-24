import { useEffect } from 'react'

import { sharePreferences } from './preferences'

/** All that the hidden webview runs with `--nsh`: it gives the app the preferences it has, and mounts neither the code nor its QR */
export default function NativeSettings() {
  useEffect(() => {
    void sharePreferences()
  }, [])

  return null
}
