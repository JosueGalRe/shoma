// Matches @container app (max-height: 500px).
const COMPACT_HEIGHT = 500

// Android Back can dismiss the keyboard without moving focus or resizing the layout viewport.
export function trackVisualViewport() {
  const viewport = globalThis.visualViewport

  if (!viewport) {
    return undefined
  }

  const { style } = document.documentElement
  const controller = new AbortController()
  const { signal } = controller
  let frame: number | undefined
  let previousHeight = 0
  let previousTop = 0

  const update = () => {
    frame = undefined

    const { height, offsetTop, scale } = viewport

    // Leave pinch zoom and panning to the browser.
    if (scale > 1 || height <= 0) {
      return
    }

    const fullHeight = height >= globalThis.innerHeight - 1
    const top = fullHeight ? 0 : offsetTop

    if (fullHeight && (offsetTop || globalThis.scrollY || globalThis.scrollX)) {
      globalThis.scrollTo(0, 0)
    }

    if (height !== previousHeight) {
      style.setProperty('--app-height', `${height}px`)
      previousHeight = height
    }

    if (top !== previousTop) {
      style.setProperty('--app-top', top ? `${top}px` : '')
      previousTop = top
    }
  }

  const schedule = () => {
    frame ??= requestAnimationFrame(update)
  }

  viewport.addEventListener('resize', schedule, { signal })
  viewport.addEventListener('scroll', schedule, { signal })
  globalThis.addEventListener('resize', schedule, { signal })
  globalThis.addEventListener('orientationchange', schedule, { signal })
  globalThis.addEventListener('focusout', schedule, { signal })
  globalThis.addEventListener('blur', schedule, { signal })
  update()

  return () => {
    controller.abort()

    if (frame !== undefined) {
      cancelAnimationFrame(frame)
    }

    style.removeProperty('--app-height')
    style.removeProperty('--app-top')
  }
}

// Scroll only on entry, after the app container has applied the compact layout.
export function onCompactViewport(onEnter: () => void) {
  const viewport = globalThis.visualViewport
  let wasCompact = (viewport?.height ?? globalThis.innerHeight) <= COMPACT_HEIGHT

  function resize(height: number) {
    const compact = height <= COMPACT_HEIGHT

    if (compact && !wasCompact) {
      onEnter()
    }

    wasCompact = compact
  }

  if (viewport) {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        resize(entry.contentRect.height)
      }
    })

    observer.observe(document.body)

    return () => {
      observer.disconnect()
    }
  }

  function handleWindowResize() {
    resize(globalThis.innerHeight)
  }

  globalThis.addEventListener('resize', handleWindowResize)

  return () => {
    globalThis.removeEventListener('resize', handleWindowResize)
  }
}
