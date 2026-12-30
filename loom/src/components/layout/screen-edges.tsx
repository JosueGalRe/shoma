import { attrs, create } from '@stylexjs/stylex'

// Last at -1 paints over both ScreenBackground and the lobby banner, below all controls.
export function ScreenEdges() {
  return <div aria-hidden="true" {...attrs(styles.edges)} />
}

const styles = create({
  edges: {
    backgroundImage:
      'linear-gradient(var(--app-background) 1px, transparent calc(96px + env(safe-area-inset-top))), linear-gradient(to top, var(--app-background) 1px, transparent calc(48px + env(safe-area-inset-bottom)))',
    display: { '@media (width < 740px), (display-mode: standalone)': 'block', default: 'none' },
    inset: 0,
    pointerEvents: 'none',
    position: 'fixed',
    zIndex: -1,
  },
})
