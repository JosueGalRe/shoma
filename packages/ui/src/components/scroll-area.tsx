import type { JSX } from '@solidjs/web'
import { createEffect, createSignal } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'

import { color } from '../tokens/color.stylex'
import { toast } from '../tokens/toast.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface ScrollAreaProps {
  children: JSX.Element
  // The content box inside the scroll, e.g. its padding and layout
  contentStyle?: StyleXStyles
  // The scroll box itself, sized by its parent (e.g. flexGrow: 1)
  style?: StyleXStyles
}

// Not drawn in the Figma: a native scroll with a thin styled thumb. While a toast shows it scrolls on until its end
// Is above it, or lets what's around it scroll when it has no vertical overflow itself
export function ScrollArea(props: ScrollAreaProps) {
  const [viewport, setViewport] = createSignal<HTMLDivElement | null>(null)
  const [hasOverflowY, setHasOverflowY] = createSignal(false)

  createEffect(viewport, (node) => {
    if (!node) {
      return undefined
    }

    const update = () => {
      setHasOverflowY(node.scrollHeight > node.clientHeight + 1)
    }

    update()

    if (typeof ResizeObserver === 'undefined') {
      return undefined
    }

    const observer = new ResizeObserver(update)

    observer.observe(node)

    if (node.firstElementChild) {
      observer.observe(node.firstElementChild)
    }

    return () => {
      observer.disconnect()
    }
  })

  return (
    <div {...attrs(styles.root, props.style)}>
      <div ref={setViewport} {...attrs(styles.viewport, !hasOverflowY() && styles.viewportWhole)}>
        <div {...attrs(props.contentStyle)}>{props.children}</div>
      </div>
    </div>
  )
}

const styles = create({
  root: {
    minHeight: 0,
    position: 'relative',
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
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollPaddingBlockEnd: toast.room,
    scrollbarColor: `${color.border} transparent`,
    scrollbarWidth: 'thin',
  },
  // On a short screen what's around it may be what scrolls, also from over it
  viewportWhole: {
    overscrollBehavior: { '@container app (max-height: 500px)': 'auto', default: 'contain' },
  },
})
