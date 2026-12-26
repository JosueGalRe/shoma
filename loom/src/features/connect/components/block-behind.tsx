import { useLayoutEffect, useRef } from 'react'

import type { BlockBehindProps } from '../connect-types'

// Inside the notice: while it's open, nothing else in the window takes a tap, the keyboard or the focus. A modal alone
// Leaves out Social's panel, which isn't under its screens' backdrop, and what opens anew as the window's width changes
export function BlockBehind({ active }: BlockBehindProps) {
  const ref = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    if (!active) {
      return undefined
    }

    const blocked = new Set<Element>()

    function block() {
      for (const element of document.body.children) {
        if (element.contains(ref.current)) {
          // A dialog that opens anew under it hides all but itself
          element.removeAttribute('aria-hidden')
        } else if (!element.hasAttribute('inert')) {
          element.toggleAttribute('inert', true)
          blocked.add(element)
        }
      }
    }

    // Social moves to another layer when the window's width changes its layout
    const observer = new MutationObserver(block)

    block()
    observer.observe(document.body, { childList: true })

    for (const element of document.body.children) {
      if (element.contains(ref.current)) {
        observer.observe(element, { attributeFilter: ['aria-hidden'] })
      }
    }

    return () => {
      observer.disconnect()

      blocked.forEach((element) => {
        element.toggleAttribute('inert', false)
      })
    }
  }, [active])

  return <span ref={ref} hidden />
}
