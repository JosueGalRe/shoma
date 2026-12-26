// The controls at the bottom of what's in front, which the toasts stay over: a ref for each element of them, whose heights
// Add up in a CSS variable as they grow, shrink, come and go. `slidesIn` when they come with an animation of their own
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

  return (element: HTMLElement | null) => {
    if (!element) {
      return undefined
    }

    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            heights.set(element, element.offsetHeight)

            write((isGrowing) => {
              return isGrowing || element.getAnimations().length > 0
            })
          })

    heights.set(element, element.offsetHeight)

    write((isGrowing) => {
      return isGrowing && !slidesIn
    })

    // Its padding too: over an open keyboard that's all that changes
    observer?.observe(element, { box: 'border-box' })

    return () => {
      observer?.disconnect()
      heights.delete(element)

      // After the commit, where the next screen's may take its place
      queueMicrotask(() => {
        write(() => {
          return false
        })
      })
    }
  }
}

// A bottom sheet's footer
export const sheetFoot = createToastFoot('--toast-sheet-foot', { slidesIn: true })
// The toast itself, for what scrolls under it to end above it
export const toastBox = createToastFoot('--toast-height')
