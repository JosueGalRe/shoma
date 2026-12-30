import { onCleanup } from 'solid-js'

import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

interface PanelSlotProps {
  onElement: (element: HTMLDivElement | null) => void
}

export function PanelSlot(props: PanelSlotProps) {
  onCleanup(() => {
    props.onElement(null)
  })

  return <div ref={props.onElement} {...attrs(styles.panel)} />
}

const styles = create({
  // Social at the screens' right, as in the client; it gives up its width first. Contained, so the sheets Social opens
  // In it keep their fixed viewport to its box
  panel: {
    // The toasts are over the screens, not here
    '--toast-height': '0px',
    borderInlineStartColor: color.border,
    borderInlineStartStyle: 'solid',
    borderInlineStartWidth: 1,
    contain: 'paint',
    flexBasis: 412,
    flexShrink: 1,
    minWidth: 320,
    position: 'relative',
  },
})
