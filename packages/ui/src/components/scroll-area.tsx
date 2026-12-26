import type { ReactNode } from 'react'

import { ScrollArea as BaseScrollArea } from '@base-ui/react/scroll-area'
import { create, props } from '@stylexjs/stylex'

import { color } from '../tokens/color.stylex'
import { toast } from '../tokens/toast.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface ScrollAreaProps {
  children: ReactNode
  // The content box inside the scroll, e.g. its padding and layout
  contentStyle?: StyleXStyles
  // The scroll box itself, sized by its parent (e.g. flexGrow: 1)
  style?: StyleXStyles
}

// Not drawn in the Figma: a native scroll with a thin overlay thumb that shows while scrolling or hovering. While a toast
// Shows it scrolls on until its end is above it, or makes what's around it do so where it doesn't scroll itself
export function ScrollArea({ children, contentStyle, style }: ScrollAreaProps) {
  return (
    <BaseScrollArea.Root {...props(styles.root, style)}>
      <BaseScrollArea.Viewport
        className={(state) => {
          return props(styles.viewport, !state.hasOverflowY && styles.viewportWhole).className
        }}
      >
        <BaseScrollArea.Content {...props(contentStyle)}>{children}</BaseScrollArea.Content>
      </BaseScrollArea.Viewport>

      <BaseScrollArea.Scrollbar
        className={(state) => {
          return props(styles.scrollbar, (state.hovering || state.scrolling) && styles.scrollbarVisible).className
        }}
      >
        <BaseScrollArea.Thumb {...props(styles.thumb)} />
      </BaseScrollArea.Scrollbar>
    </BaseScrollArea.Root>
  )
}

const styles = create({
  root: {
    minHeight: 0,
    position: 'relative',
  },
  scrollbar: {
    display: 'flex',
    margin: 2,
    // Always there on a short screen, where content that fits on the others gets cut
    opacity: { '@media (max-height: 620px)': 1, default: 0 },
    pointerEvents: 'none',
    transitionDuration: '200ms',
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
    width: 4,
  },
  scrollbarVisible: {
    opacity: 1,
    pointerEvents: 'auto',
  },
  thumb: {
    backgroundColor: color.border,
    borderRadius: 2,
    width: '100%',
  },
  viewport: {
    // After the content, whose own height and centering stay as they are
    '::after': {
      content: '""',
      display: 'block',
      height: toast.room,
      transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
      transitionProperty: 'height',
      transitionTimingFunction: 'ease-out',
    },
    height: '100%',
    outlineColor: color.focusRing,
    outlineOffset: -2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    overscrollBehavior: 'contain',
    scrollPaddingBlockEnd: toast.room,
  },
  // On a short screen what's around it may be what scrolls, also from over it
  viewportWhole: {
    overscrollBehavior: { '@media (max-height: 500px)': 'auto', default: 'contain' },
  },
})
