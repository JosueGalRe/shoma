import { createSignal, onSettled } from 'solid-js'

import { viewTransition } from './view-transition'

const sections = ['top', 'how-it-works', 'security', 'download', 'faq'] as const
const scrollTolerance = 8

type Section = (typeof sections)[number]

export function useSectionNavigation() {
  const [activeSection, setActiveSection] = createSignal<Exclude<Section, 'top'> | null>(null)
  let pinnedScrollY: number | undefined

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
    const jump = () => {
      if (location.hash !== link.hash) {
        history.pushState(null, '', link.hash)
      }

      if (id === 'top') {
        window.scrollTo({ behavior: 'instant', top: 0 })
      } else {
        target.scrollIntoView({ behavior: 'instant', block: 'start' })
      }

      // Several targets can share the same scroll position on a tall viewport.
      pinnedScrollY = window.scrollY

      if (event.detail === 0) {
        target.tabIndex = -1
        target.focus({ preventScroll: true })
      }

      setActiveSection(section)
    }

    if (activeSection() === section && window.scrollY === pinnedScrollY) {
      jump()
    } else {
      viewTransition('section-crossfade', jump)
    }
  }

  onSettled(() => {
    const targets = sections.map((id) => {
      return { element: document.getElementById(id), id }
    })
    const line = 160
    const footer = document.querySelector('footer')

    function sync() {
      const { scrollY } = globalThis

      if (pinnedScrollY !== undefined && Math.abs(scrollY - pinnedScrollY) <= scrollTolerance) {
        return
      }

      pinnedScrollY = undefined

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

    function onPopState() {
      pinnedScrollY = undefined
      sync()
    }

    document.addEventListener('click', navigate)
    globalThis.addEventListener('scroll', sync, { passive: true })
    globalThis.addEventListener('popstate', onPopState)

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
      document.removeEventListener('click', navigate)
      observer?.disconnect()
      globalThis.removeEventListener('scroll', sync)
      globalThis.removeEventListener('popstate', onPopState)
    }
  })

  return activeSection
}
