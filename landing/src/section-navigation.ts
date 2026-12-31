import { createSignal, onSettled } from 'solid-js'

import { viewTransition } from './view-transition'

const sections = ['top', 'how-it-works', 'security', 'download', 'faq'] as const

type Section = (typeof sections)[number]

export function useSectionNavigation() {
  const [activeSection, setActiveSection] = createSignal<Exclude<Section, 'top'> | null>(null)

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

    viewTransition('section-crossfade', () => {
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

      setActiveSection(id === 'top' ? null : id)
    })
  }

  onSettled(() => {
    const targets = sections.map((id) => {
      return { element: document.getElementById(id), id }
    })
    const line = 160

    function sync() {
      // FAQ can hit the end of the document before its heading reaches the header.
      const height = document.documentElement.scrollHeight

      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= height - 1) {
        setActiveSection('faq')

        return
      }

      const current = targets.find(({ element }) => {
        return element && element.getBoundingClientRect().bottom > line
      })

      setActiveSection(current && current.id !== 'top' ? current.id : null)
    }

    document.addEventListener('click', navigate)

    let observer: IntersectionObserver | undefined

    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(sync, { rootMargin: `-${line}px 0px 0px`, threshold: [0, 1] })

      for (const { element } of targets) {
        if (element) {
          observer.observe(element)
        }
      }

      const footer = document.querySelector('footer')

      if (footer) {
        observer.observe(footer)
      }
    } else {
      sync()
      window.addEventListener('scroll', sync, { passive: true })
    }

    return () => {
      document.removeEventListener('click', navigate)
      observer?.disconnect()
      window.removeEventListener('scroll', sync)
    }
  })

  return activeSection
}
