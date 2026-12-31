import { flush } from 'solid-js'

import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { LandingPage } from '../src/landing-page'

function page() {
  render(() => {
    return <LandingPage />
  })

  return within(screen.getByRole('banner'))
}

const indicator = '[data-nav-indicator]'

beforeEach(() => {
  vi.spyOn(console, 'warn')
  vi.spyOn(console, 'error')
})

afterEach(() => {
  cleanup()
  history.replaceState(null, '', '/')
  Reflect.deleteProperty(document, 'startViewTransition')
  vi.unstubAllGlobals()
  expect(console.warn).not.toHaveBeenCalled()
  expect(console.error).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})

function mockTransitions() {
  const start = vi.fn((commit: () => void) => {
    expect(document.documentElement.dataset.vt).toBe('section-crossfade')
    commit()

    return { finished: Promise.resolve(), ready: Promise.resolve() }
  })

  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start })

  return start
}

it('jumps and moves the single diamond inside the section crossfade', () => {
  const header = page()
  const target = screen.getByRole('region', { name: /Before you queue/ })
  const scroll = vi.fn()
  const start = mockTransitions()

  target.scrollIntoView = scroll
  expect(header.queryByRole('link', { current: 'location' })).toBeNull()
  expect(fireEvent.click(header.getByRole('link', { name: 'FAQ' }))).toBe(false)
  expect(start).toHaveBeenCalledOnce()
  expect(scroll).toHaveBeenCalledWith({ behavior: 'instant', block: 'start' })
  expect(location.hash).toBe('#faq')
  expect(header.getByRole('link', { current: 'location', name: 'FAQ' }).querySelector(indicator)).not.toBeNull()
  expect(document.querySelectorAll(indicator)).toHaveLength(1)
})

it('highlights Download from the hero CTA without a diamond and clears it on return to top', () => {
  const header = page()
  const scroll = vi.fn()

  vi.stubGlobal('scrollTo', scroll)
  screen.getByRole('region', { name: /Install Conduit/ }).scrollIntoView = vi.fn()
  fireEvent.click(screen.getByRole('link', { name: 'Download Conduit' }))
  expect(location.hash).toBe('#download')
  expect(header.getByRole('link', { current: 'location', name: 'Download' })).toBeDefined()
  expect(document.querySelector(indicator)).toBeNull()
  fireEvent.click(header.getByRole('link', { name: 'Sho’ma' }))
  expect(location.hash).toBe('#top')
  expect(scroll).toHaveBeenCalledWith({ behavior: 'instant', top: 0 })
  expect(header.queryByRole('link', { current: 'location' })).toBeNull()
})

it('leaves modified and secondary clicks to the browser', () => {
  const link = page().getByRole('link', { name: 'FAQ' })
  const prevented: boolean[] = []

  function capture(event: MouseEvent) {
    prevented.push(event.defaultPrevented)
    event.preventDefault()
  }

  document.addEventListener('click', capture)
  fireEvent.click(link, { metaKey: true })
  fireEvent.click(link, { button: 1 })
  document.removeEventListener('click', capture)
  expect(prevented).toEqual([false, false])
  expect(location.hash).toBe('')
})

function tallPage(jumpY = 1880) {
  const sync = vi.fn<() => void>()
  const observe = vi.fn()
  const disconnect = vi.fn()

  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: () => void) {
        sync.mockImplementation(callback)
      }
      observe = observe
      disconnect = disconnect
    },
  )

  vi.stubGlobal('innerHeight', 2060)
  vi.stubGlobal('scrollY', 0)
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(2100)
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(4000)

  const header = page()
  const walkthrough = document.getElementById('how-it-works')
  const security = document.getElementById('security')
  const faq = document.getElementById('faq')
  const download = document.getElementById('download')
  const footer = screen.getByRole('contentinfo')

  if (!walkthrough || !security || !faq || !download) {
    throw new Error('Missing navigation targets')
  }

  security.getBoundingClientRect = () => {
    return new DOMRect(0, 1500 - window.scrollY, 980, 600)
  }

  footer.getBoundingClientRect = () => {
    return new DOMRect(0, 3800 - window.scrollY, 980, 200)
  }

  function jump() {
    vi.stubGlobal('scrollY', jumpY)
  }

  faq.scrollIntoView = jump
  download.scrollIntoView = jump

  return { disconnect, faq, footer, header, observe, security, sync, walkthrough }
}

it('tracks the section under the header on native scroll and disconnects on disposal', () => {
  const { header, sync, observe, disconnect, security, walkthrough } = tallPage()

  expect(observe).toHaveBeenCalledWith(walkthrough)
  expect(observe).toHaveBeenCalledWith(security)
  vi.stubGlobal('scrollY', 1800)
  sync()
  flush()
  expect(header.getByRole('link', { current: 'location', name: 'Security' }).querySelector(indicator)).not.toBeNull()
  expect(location.hash).toBe('')
  cleanup()
  expect(disconnect).toHaveBeenCalledOnce()
})

it.each(['FAQ', 'Download'])('keeps %s active when Security still crosses the header after a jump', (name) => {
  const { header, sync } = tallPage()

  mockTransitions()
  fireEvent.click(header.getByRole('link', { name }))
  sync()
  flush()

  expect(header.getByRole('link', { current: 'location' }).textContent).toBe(name)
})

it('keeps Download active even when its jump reaches the end of the page', () => {
  const { header, sync } = tallPage(1900)

  fireEvent.click(header.getByRole('link', { name: 'Download' }))
  sync()
  flush()

  expect(header.getByRole('link', { current: 'location' }).textContent).toBe('Download')
})

it('skips a second FAQ crossfade while restoring the hash and keyboard focus', () => {
  const { header, faq } = tallPage()
  const start = mockTransitions()
  const link = header.getByRole('link', { name: 'FAQ' })

  fireEvent.click(link, { detail: 1 })
  history.replaceState(null, '', '/')
  fireEvent.click(link, { detail: 0 })

  expect(start).toHaveBeenCalledOnce()
  expect(location.hash).toBe('#faq')
  expect(document.activeElement).toBe(faq)
})

it('resumes tracking immediately once scrolling exceeds eight pixels from the jump', () => {
  const { header, sync } = tallPage()

  fireEvent.click(header.getByRole('link', { name: 'FAQ' }))
  vi.stubGlobal('scrollY', 1872)
  fireEvent.scroll(window)
  sync()
  flush()
  expect(header.getByRole('link', { current: 'location' }).textContent).toBe('FAQ')

  vi.stubGlobal('scrollY', 1871)
  fireEvent.scroll(window)
  flush()
  expect(header.getByRole('link', { current: 'location' }).textContent).toBe('Security')
})

it('releases the clicked section on history traversal without a scroll', () => {
  const { header } = tallPage()

  fireEvent.click(header.getByRole('link', { name: 'FAQ' }))
  window.dispatchEvent(new PopStateEvent('popstate'))
  flush()

  expect(header.getByRole('link', { current: 'location' }).textContent).toBe('Security')
})

it.each([
  { bottom: 2200, height: 4000, reason: 'document end' },
  { bottom: 2108, height: 4100, reason: 'footer' },
])('uses the taller viewport within eight pixels of the $reason on manual scroll', ({ bottom, height }) => {
  const { footer, header } = tallPage()

  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(height)
  vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, bottom - 200, 980, 200))
  vi.stubGlobal('scrollY', 1892)
  fireEvent.scroll(window)
  flush()

  expect(header.getByRole('link', { current: 'location' }).textContent).toBe('FAQ')
})

it('leaves the top unselected even when the entire page fits', () => {
  const { header, sync } = tallPage()

  vi.stubGlobal('innerHeight', 4000)
  sync()
  flush()

  expect(header.queryByRole('link', { current: 'location' })).toBeNull()
})
