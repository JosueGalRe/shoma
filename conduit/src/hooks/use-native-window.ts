import { useCallback, useEffect, useRef, useState } from 'react'

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import { followVisibility, windowChange } from './use-native-window-utils'

/**
 * Whether the main window is the native one (`--nsh`). This window then shows only for its overlays, and an update waits
 * until that window is open, or until the user asks for it.
 */
export function useNativeWindow(onClosed: () => void) {
  const [isNative, setIsNative] = useState(false)
  const [holdsUpdate, setHoldsUpdate] = useState(true)
  // Counts the times the native window came to the front, which brings back what is still open here
  const [mainShown, setMainShown] = useState(0)

  const releaseUpdate = useCallback(() => {
    setHoldsUpdate(false)
  }, [])

  useEffect(() => {
    let mounted = true
    const unlisteners: (() => void)[] = []

    const keep = (unlisten: () => void) => {
      if (mounted) {
        unlisteners.push(unlisten)
      } else {
        unlisten()
      }
    }

    const follow = async () => {
      keep(
        await listen('webview-window-closed', () => {
          setHoldsUpdate(true)
          onClosed()
        }),
      )

      keep(
        await followVisibility(
          {
            isVisible: () => {
              return invoke<boolean>('is_native_window_visible')
            },
            listen,
          },
          (visible) => {
            if (!mounted) {
              return
            }

            setHoldsUpdate(!visible)

            if (visible) {
              setMainShown((count) => {
                return count + 1
              })
            }
          },
        ),
      )

      const native = await invoke<boolean>('check_native')

      if (mounted) {
        setIsNative(native)
      }
    }

    follow().catch((error) => {
      console.error('failed to follow the native window:', error)
    })

    return () => {
      mounted = false

      for (const unlisten of unlisteners) {
        unlisten()
      }
    }
  }, [onClosed])

  return { holdsUpdate, isNative, mainShown, releaseUpdate }
}

/** Shows and hides this window with its overlays, one call after another so a late one can't undo the next */
export function useOverlayWindow(isNative: boolean, overlays: string[], mainShown: number) {
  const drawn = useRef<string[]>([])
  const seen = useRef(mainShown)
  const calls = useRef(Promise.resolve())

  useEffect(() => {
    if (!isNative) {
      return
    }

    if (seen.current !== mainShown) {
      seen.current = mainShown
      drawn.current = []
    }

    const change = windowChange(drawn.current, overlays)

    drawn.current = overlays

    if (change) {
      calls.current = calls.current
        .then(() => {
          return invoke<void>('show_webview_window', { visible: change === 'show' })
        })
        .catch((error) => {
          console.error('failed to show or hide the window:', error)
        })
    }
  })
}
