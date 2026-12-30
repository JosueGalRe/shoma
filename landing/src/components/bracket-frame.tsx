import type { JSX } from '@solidjs/web'

import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface BracketFrameProps {
  readonly accent?: 'mana' | 'subtle'
  readonly children: JSX.Element
  readonly style?: StyleXStyles
}

export function BracketFrame(props: BracketFrameProps) {
  const muted = () => {
    return props.accent === 'subtle' && styles.cornerMuted
  }

  return (
    <div {...attrs(styles.root, props.accent === 'subtle' ? styles.subtleBorder : styles.manaBorder, props.style)}>
      <span aria-hidden="true" {...attrs(styles.corner, styles.topLeft, muted())} />

      <span aria-hidden="true" {...attrs(styles.corner, styles.topRight, muted())} />

      <span aria-hidden="true" {...attrs(styles.corner, styles.bottomLeft, muted())} />

      <span aria-hidden="true" {...attrs(styles.corner, styles.bottomRight, muted())} />

      {props.children}
    </div>
  )
}

const inset = 10

const styles = create({
  bottomLeft: {
    borderBottomWidth: 1.5,
    borderLeftWidth: 1.5,
    bottom: inset,
    height: 28,
    left: inset,
  },
  bottomRight: {
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
    bottom: inset,
    height: 28,
    right: inset,
  },
  corner: {
    borderColor: 'rgb(255 255 255 / 78%)',
    borderStyle: 'solid',
    borderWidth: 0,
    pointerEvents: 'none',
    position: 'absolute',
    width: 24,
  },
  cornerMuted: {
    borderColor: 'rgb(201 222 228 / 42%)',
  },
  manaBorder: {
    backgroundImage: 'linear-gradient(160deg, rgb(20 38 48 / 92%), rgb(7 14 21 / 96%) 65%)',
    borderImageSlice: 1,
    borderImageSource: `linear-gradient(160deg, ${color.focusRing}, #36c8f3 45%, ${color.border})`,
    borderStyle: 'solid',
    borderWidth: 1,
    boxShadow: '0 24px 60px rgb(2 8 14 / 65%), inset 0 1px 0 rgb(201 222 228 / 16%)',
  },
  root: {
    boxSizing: 'border-box',
    minWidth: 0,
    position: 'relative',
  },
  subtleBorder: {
    backgroundColor: 'rgb(9 15 21 / 88%)',
    borderColor: color.border,
    borderStyle: 'solid',
    borderWidth: 1,
    boxShadow: '0 18px 44px rgb(2 8 14 / 50%)',
  },
  topLeft: {
    borderLeftWidth: 1.5,
    borderTopWidth: 1.5,
    height: 22,
    left: inset,
    top: inset,
  },
  topRight: {
    borderRightWidth: 1.5,
    borderTopWidth: 1.5,
    height: 22,
    right: inset,
    top: inset,
  },
})
