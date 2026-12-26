import { createContext, useContext, useLayoutEffect } from 'react'

// Where the kit's modals, sheets and toasts open: null is the whole window. A box that contains its fixed children
// (a column of a wide layout, Social's panel) keeps them over it instead
export const OverlayContainer = createContext<HTMLElement | null>(null)

export function useOverlayContainer(): HTMLElement | null {
  return useContext(OverlayContainer)
}

// Told as each modal or sheet inside it opens (1) and closes (-1), for what must not open over them
export const OverlayCounter = createContext<((change: 1 | -1) => void) | null>(null)

export function useCountedOverlay(open: boolean): void {
  const count = useContext(OverlayCounter)

  useLayoutEffect(() => {
    if (!open || !count) {
      return undefined
    }

    count(1)

    return () => {
      count(-1)
    }
  }, [count, open])
}
