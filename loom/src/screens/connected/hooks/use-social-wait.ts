import { type Accessor, createMemo, createSignal } from 'solid-js'

interface SocialWait {
  // For the screens' modals and sheets, as `OverlayCounter`
  countOverlay: (change: 1 | -1) => void
  isWaiting: Accessor<boolean>
}

// Social, open beside a sheet or modal of the screens, would open over the screens but under it once the window is
// Narrow: two layers at once, each hiding the other. It waits, still open, until they close
export function useSocialWait(docked: Accessor<boolean>): SocialWait {
  const [overlays, setOverlays] = createSignal(0)
  const waitState = createMemo<{ isWaiting: boolean; wasDocked: boolean }>((previous) => {
    const isDocked = docked()
    const count = overlays()

    if (previous === undefined) {
      return { isWaiting: false, wasDocked: isDocked }
    }

    if (isDocked !== previous.wasDocked) {
      return { isWaiting: !isDocked && count > 0, wasDocked: isDocked }
    }

    if (previous.isWaiting && count === 0) {
      return { isWaiting: false, wasDocked: isDocked }
    }

    return previous
  })

  const isWaiting = createMemo(() => {
    return waitState().isWaiting
  })

  const countOverlay = (change: 1 | -1) => {
    setOverlays((count) => {
      return count + change
    })
  }

  return { countOverlay, isWaiting }
}
