import { onSettled } from 'solid-js'

import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { LandscapeWarning } from './landscape-warning'
import { trackVisualViewport } from './visual-viewport'

import type { AppShellProps } from './app-shell-types'

// The Figma only draws 412px phones, so tablets and desktops get the same column, centered, with Social beside it
// Once connected
export function AppShell(props: AppShellProps) {
  onSettled(trackVisualViewport)

  return (
    <div {...attrs(styles.root, props.wide && styles.wide)}>
      <LandscapeWarning />

      {props.children}
    </div>
  )
}

const styles = create({
  root: {
    boxSizing: 'border-box',
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    height: 'var(--app-height, 100dvh)',
    // ScreenBackground sits at z-index -1; without its own stacking context the body's background covers it
    isolation: 'isolate',
    marginInline: 'auto',
    maxWidth: 480,
    overflow: 'hidden',
    paddingBottom: 'env(safe-area-inset-bottom)',
    paddingLeft: 'env(safe-area-inset-left)',
    paddingRight: 'env(safe-area-inset-right)',
    paddingTop: 'env(safe-area-inset-top)',
    position: 'relative',
  },
  // The screens' 480px column and Social's 412px panel
  wide: {
    maxWidth: 892,
  },
})
