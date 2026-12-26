import { useCallback, useState } from 'react'

interface SocialWait {
  // For the screens' modals and sheets, as `OverlayCounter`
  countOverlay: (change: 1 | -1) => void
  isWaiting: boolean
}

// Social, open beside a sheet or modal of the screens, would open over the screens but under it once the window is
// Narrow: two layers at once, each hiding the other. It waits, still open, until they close
export function useSocialWait(docked: boolean): SocialWait {
  const [overlays, setOverlays] = useState(0)
  const [wasDocked, setWasDocked] = useState(docked)
  const [isWaiting, setIsWaiting] = useState(false)

  if (docked !== wasDocked) {
    setWasDocked(docked)
    setIsWaiting(!docked && overlays > 0)
  } else if (isWaiting && overlays === 0) {
    setIsWaiting(false)
  }

  const countOverlay = useCallback((change: 1 | -1) => {
    setOverlays((count) => {
      return count + change
    })
  }, [])

  return { countOverlay, isWaiting }
}
