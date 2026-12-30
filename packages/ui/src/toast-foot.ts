import { type Accessor, createEffect, createSignal } from 'solid-js'

// The controls at the bottom of what's in front, which the toasts stay over: call the returned factory inside a
// Component body to get a ref callback whose element's height adds up in a CSS variable as it grows, shrinks, comes
// And goes. `slidesIn` when it comes with an animation of its own
export function createToastFoot(property: `--${string}`, { slidesIn = false } = {}) {
  const heights = new Map<HTMLElement, number>()
  let last = 0

  // The toasts glide to where it leaves them, but never behind it: as it grows, or while its height is what's animated,
  // They're moved with it
  function write(moves: (isGrowing: boolean) => boolean) {
    const total = [...heights.values()].reduce((sum, height) => {
      return sum + height
    }, 0)

    if (total === last) {
      return
    }

    const { style } = document.documentElement
    const isMoving = moves(total > last)

    last = total

    if (isMoving) {
      style.setProperty('--toast-glide', '0s')
    }

    style.setProperty(property, `${total}px`)

    // Reading it applies the move, so it has no glide left to do
    if (isMoving && document.documentElement.offsetHeight >= 0) {
      style.removeProperty('--toast-glide')
    }
  }

  return function useToastFootRef(active?: Accessor<boolean>): (element: HTMLElement | null) => void {
    const [element, setElement] = createSignal<HTMLElement | null>(null)

    createEffect(
      () => {
        return active && !active() ? null : element()
      },
      (node) => {
        if (!node) {
          return undefined
        }

        const observer =
          typeof ResizeObserver === 'undefined'
            ? undefined
            : new ResizeObserver(() => {
                heights.set(node, node.offsetHeight)

                write((isGrowing) => {
                  return isGrowing || node.getAnimations().length > 0
                })
              })

        heights.set(node, node.offsetHeight)

        write((isGrowing) => {
          return isGrowing && !slidesIn
        })

        // Its padding too: over an open keyboard that's all that changes
        observer?.observe(node, { box: 'border-box' })

        return () => {
          observer?.disconnect()
          heights.delete(node)

          // After the commit, where the next screen's may take its place
          queueMicrotask(() => {
            write(() => {
              return false
            })
          })
        }
      },
    )

    return setElement
  }
}

let covers = 0

// While a full-height sheet is up, the screens' bottom action is under it: a 0 for the app to multiply its height by, so the
// Toasts go down to the sheet's own foot. Until it's called back
export function coverScreenFoot(): () => void {
  covers += 1
  document.documentElement.style.setProperty('--toast-screen', '0')

  return () => {
    covers -= 1

    if (covers === 0) {
      document.documentElement.style.removeProperty('--toast-screen')
    }
  }
}

// A bottom sheet's footer
export const sheetFoot = createToastFoot('--toast-sheet-foot', { slidesIn: true })
// The toast itself, for what scrolls under it to end above it
export const toastBox = createToastFoot('--toast-height')
