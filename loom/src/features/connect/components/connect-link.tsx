import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import type { ConnectLinkProps } from './connect-link-types'

// The pairing screens' gold lines ("or scan the QR code", "Recent sessions"), with a 48px target around the text
export function ConnectLink(props: ConnectLinkProps) {
  return (
    <button
      ref={(element) => {
        props.ref?.(element)
      }}
      type="button"
      onClick={() => {
        props.onClick()
      }}
      {...attrs(text.heading3, styles.link)}
    >
      {props.children}
    </button>
  )
}

const styles = create({
  link: {
    WebkitTapHighlightColor: 'transparent',
    backgroundColor: { ':active': color.pressed, default: 'transparent' },
    color: color.brand,
    cursor: 'pointer',
    minHeight: 48,
    outlineColor: color.focusRing,
    outlineOffset: -2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    paddingInline: 16,
    textAlign: 'center',
    touchAction: 'manipulation',
    transitionDuration: '150ms',
    transitionProperty: 'background-color',
    transitionTimingFunction: 'ease-out',
  },
})
