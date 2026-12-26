const LANDSCAPE_QUERY = '(orientation: landscape)'

// The keyboard leaves a phone held upright less height than width, which the media query calls landscape; the screen's own
// Orientation doesn't change with it. Not there in older browsers, nor in iOS's before 16.4, whose keyboard takes no height
function getIsScreenUpright() {
  return 'orientation' in globalThis.screen && globalThis.screen.orientation.type.startsWith('portrait')
}

export function getIsLandscapeMobile() {
  if (typeof globalThis === 'undefined') {
    return false
  }

  return globalThis.matchMedia(LANDSCAPE_QUERY).matches && globalThis.innerWidth < 768 && !getIsScreenUpright()
}

export function subscribeToOrientationChanges(callback: () => void) {
  if (typeof globalThis === 'undefined') {
    return () => {}
  }

  const mediaQuery = globalThis.matchMedia(LANDSCAPE_QUERY)

  globalThis.addEventListener('resize', callback)
  mediaQuery.addEventListener('change', callback)
  // Turned with the keyboard open, the query may say the same all along
  globalThis.screen.orientation?.addEventListener('change', callback)

  return () => {
    globalThis.removeEventListener('resize', callback)
    mediaQuery.removeEventListener('change', callback)
    globalThis.screen.orientation?.removeEventListener('change', callback)
  }
}
