import { createSignal, onSettled } from 'solid-js'

import { viewTransition } from './view-transition'

const sections = ['top', 'how-it-works', 'security', 'download', 'faq'] as const
const scrollKeys = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])
const scrollTolerance = 8

type Section = (typeof sections)[number]

export function useSectionNavigation() {
  const [activeSection, setActiveSection] = createSignal<Exclude<Section, 'top'> | null>(null)
  let pinned = false

  function navigate(event: MouseEvent) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return
    }

    const link = event.target instanceof Element && event.target.closest('a[href^="#"]')

    if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute('download')) {
      return
    }

    const id = sections.find((section) => {
      return link.hash === `#${section}`
    })
    const target = id && document.getElementById(id)

    if (!id || !target) {
      return
    }

    event.preventDefault()

    const section = id === 'top' ? null : id
    const repeat = pinned && activeSection() === section

    // Browser chrome and layout changes can shift the scroll position without user input.
    pinned = true

    const jump = () => {
      pinned = true

      if (location.hash !== link.hash) {
        history.pushState(null, '', link.hash)
      }

      if (id === 'top') {
        window.scrollTo({ behavior: 'instant', top: 0 })
      } else {
        target.scrollIntoView({ behavior: 'instant', block: 'start' })
      }

      if (event.detail === 0) {
        target.tabIndex = -1
        target.focus({ preventScroll: true })
      }

      setActiveSection(section)
    }

    if (repeat) {
      jump()
    } else {
      viewTransition('section-crossfade', jump)
    }
  }

  function onWheel(event: WheelEvent) {
    if (pinned && (event.deltaY !== 0 || event.deltaX !== 0)) {
      pinned = false
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!pinned || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || !scrollKeys.has(event.key)) {
      return
    }

    const { target } = event

    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.matches('input, textarea, select') ||
        (event.key === ' ' && target.matches('button, a')))
    ) {
      return
    }

    pinned = false
  }

  function onPointerDown(event: PointerEvent) {
    if (pinned && event.pointerType === 'mouse' && event.clientX >= document.documentElement.clientWidth) {
      pinned = false
    }
  }

  onSettled(() => {
    const targets = sections.map((id) => {
      return { element: document.getElementById(id), id }
    })
    const line = 160
    const footer = document.querySelector('footer')
    let touchStartY: number | undefined

    function sync() {
      if (pinned) {
        return
      }

      const { scrollY } = globalThis

      if (scrollY <= 0) {
        setActiveSection(null)

        return
      }

      // FAQ can hit the end of the document before its heading reaches the header.
      const viewportHeight = Math.max(window.innerHeight, document.documentElement.clientHeight)
      const height = document.documentElement.scrollHeight

      if (
        scrollY + viewportHeight >= height - scrollTolerance ||
        (footer && footer.getBoundingClientRect().bottom <= viewportHeight + scrollTolerance)
      ) {
        setActiveSection('faq')

        return
      }

      const current = targets.find(({ element }) => {
        return element && element.getBoundingClientRect().bottom > line
      })

      setActiveSection(current && current.id !== 'top' ? current.id : null)
    }

    function onTouchStart(event: TouchEvent) {
      touchStartY = event.touches.length === 1 ? event.touches[0].clientY : undefined
    }

    function clearTouch() {
      touchStartY = undefined
    }

    function onTouchMove(event: TouchEvent) {
      if (
        pinned &&
        touchStartY !== undefined &&
        event.touches.length === 1 &&
        Math.abs(event.touches[0].clientY - touchStartY) > 10
      ) {
        pinned = false
        clearTouch()
      }
    }

    function onPopState() {
      pinned = false
      sync()
    }

    const controller = new AbortController()
    const { signal } = controller
    const passive = { passive: true, signal }

    document.addEventListener('click', navigate, { signal })
    globalThis.addEventListener('scroll', sync, passive)
    globalThis.addEventListener('wheel', onWheel, passive)
    globalThis.addEventListener('touchstart', onTouchStart, passive)
    globalThis.addEventListener('touchmove', onTouchMove, passive)
    globalThis.addEventListener('touchend', clearTouch, passive)
    globalThis.addEventListener('touchcancel', clearTouch, passive)
    globalThis.addEventListener('keydown', onKeyDown, { signal })
    globalThis.addEventListener('pointerdown', onPointerDown, { signal })
    globalThis.addEventListener('popstate', onPopState, { signal })

    let observer: IntersectionObserver | undefined

    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(sync, { rootMargin: `-${line}px 0px 0px`, threshold: [0, 1] })

      for (const { element } of targets) {
        if (element) {
          observer.observe(element)
        }
      }

      if (footer) {
        observer.observe(footer)
      }
    } else {
      sync()
    }

    return () => {
      controller.abort()
      observer?.disconnect()
    }
  })

  return activeSection
}
