import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'

import type { ConnectLinkProps } from './connect-link-types'

// The pairing screens' gold lines ("or scan the QR code", "Recent sessions"), with a 48px target around the text
export function ConnectLink({ children, onClick, ref }: ConnectLinkProps) {
  return (
    <button ref={ref} type="button" onClick={onClick} {...props(text.heading3, styles.link)}>
      {children}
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
