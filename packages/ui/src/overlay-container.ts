import { type Accessor, createContext, createEffect, useContext } from 'solid-js'

// Where the kit's modals, sheets and toasts open: null is the whole window. A box that contains its fixed children
// (a column of a wide layout, Social's panel) keeps them over it instead
export const OverlayContainer = createContext<Accessor<HTMLElement | null>>(() => {
  return null
})

export function useOverlayContainer(): Accessor<HTMLElement | null> {
  return useContext(OverlayContainer)
}

// Told as each modal or sheet inside it opens (1) and closes (-1), for what must not open over them
export const OverlayCounter = createContext<((change: 1 | -1) => void) | null>(null)

export function useCountedOverlay(open: Accessor<boolean>): void {
  const count = useContext(OverlayCounter)

  createEffect(open, (isOpen) => {
    if (!isOpen || !count) {
      return undefined
    }

    count(1)

    return () => {
      count(-1)
    }
  })
}
