import { useCallback, useEffect, useRef, useState } from 'react'

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import { followVisibility, windowChange } from './use-native-window-utils'

/**
 * Whether the main window is the native one (`--nsh`). This window then shows only for an update, which waits until that
 * window is open.
 */
export function useNativeWindow() {
  const [isNative, setIsNative] = useState(false)
  const [holdsUpdate, setHoldsUpdate] = useState(true)
  // Counts the times an update still open here has to come back: with the native window, or because the user looked for it
  const [shows, setShows] = useState(0)

  const showUpdate = useCallback(async () => {
    // Closed meanwhile, that window brings the update when it opens
    if (await invoke<boolean>('is_native_window_visible')) {
      setHoldsUpdate(false)

      setShows((count) => {
        return count + 1
      })
    }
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
              setShows((count) => {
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
  }, [])

  return { holdsUpdate, isNative, showUpdate, shows }
}

/** Shows and hides this window with its update, one call after another so a late one can't undo the next */
export function useUpdateWindow(isNative: boolean, version: string | null, shows: number) {
  const drawn = useRef<string | null>(null)
  const seen = useRef(shows)
  const calls = useRef(Promise.resolve())

  useEffect(() => {
    if (!isNative) {
      return
    }

    if (seen.current !== shows) {
      seen.current = shows
      drawn.current = null
    }

    const change = windowChange(drawn.current, version)

    drawn.current = version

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
