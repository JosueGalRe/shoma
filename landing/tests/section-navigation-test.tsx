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

function mockTransitions(defer = false) {
  const start = vi.fn((commit: () => void) => {
    expect(document.documentElement.dataset.vt).toBe('section-crossfade')

    if (!defer) {
      commit()
    }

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

  function current() {
    flush()

    return header.queryByRole('link', { current: 'location' })?.textContent
  }

  return { current, disconnect, faq, footer, header, observe, security, sync, walkthrough }
}

it('tracks the section under the header on native scroll and disconnects on disposal', () => {
  const listen = vi.spyOn(globalThis, 'addEventListener')
  const documentListen = vi.spyOn(document, 'addEventListener')
  const { header, sync, observe, disconnect, security, walkthrough } = tallPage()
  const disposed = expect.objectContaining({ signal: expect.objectContaining({ aborted: true }) })
  const events = ['scroll', 'wheel', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'keydown', 'pointerdown', 'popstate']

  expect(observe).toHaveBeenCalledWith(walkthrough)
  expect(observe).toHaveBeenCalledWith(security)
  vi.stubGlobal('scrollY', 1800)
  sync()
  flush()
  expect(header.getByRole('link', { current: 'location', name: 'Security' }).querySelector(indicator)).not.toBeNull()
  expect(location.hash).toBe('')
  cleanup()
  expect(disconnect).toHaveBeenCalledOnce()
  expect(documentListen).toHaveBeenCalledWith('click', expect.any(Function), disposed)

  for (const type of events) {
    expect(listen).toHaveBeenCalledWith(type, expect.any(Function), disposed)
  }
})

it.each(['FAQ', 'Download'])('keeps %s active across scroll clamps and observer updates', (name) => {
  const jumpY = 1740
  const { current, faq, header, sync } = tallPage(jumpY)

  mockTransitions()
  fireEvent.click(header.getByRole('link', { name }))
  fireEvent.click(within(faq).getByRole('button', { expanded: true }))

  for (const y of [jumpY, jumpY + 140, jumpY - 200, 1900]) {
    vi.stubGlobal('scrollY', y)
    fireEvent.scroll(window)
    sync()
    expect(current()).toBe(name)
  }
})

it('locks tracking before the transition commits and pins again on commit', () => {
  const { current, header, sync } = tallPage()
  const start = mockTransitions(true)

  fireEvent.click(header.getByRole('link', { name: 'FAQ' }))
  vi.stubGlobal('scrollY', 1800)
  sync()
  expect(current()).toBeUndefined()
  fireEvent.wheel(window, { deltaY: 1 })

  const [[commit]] = start.mock.calls

  commit()
  sync()
  expect(current()).toBe('FAQ')
})

it('skips a second FAQ crossfade while restoring the hash and keyboard focus', () => {
  const { header, faq } = tallPage()
  const start = mockTransitions()
  const link = header.getByRole('link', { name: 'FAQ' })

  fireEvent.click(link, { detail: 1 })
  vi.stubGlobal('scrollY', 1680)
  fireEvent.scroll(window)
  history.replaceState(null, '', '/')
  fireEvent.click(link, { detail: 0 })

  expect(start).toHaveBeenCalledOnce()
  expect(window.scrollY).toBe(1880)
  expect(location.hash).toBe('#faq')
  expect(document.activeElement).toBe(faq)
})

function pinnedFaq() {
  const { current, header, faq } = tallPage()

  fireEvent.click(header.getByRole('link', { name: 'FAQ' }))

  function scroll() {
    vi.stubGlobal('scrollY', window.scrollY - 1)
    fireEvent.scroll(window)

    return current()
  }

  return { current, faq, scroll }
}

it('ignores tap jitter until a single finger travels more than ten pixels', () => {
  const { scroll } = pinnedFaq()

  fireEvent.touchStart(window, { touches: [{ clientY: 100 }] })
  fireEvent.touchMove(window, { touches: [{ clientY: 90 }] })
  expect(scroll()).toBe('FAQ')
  fireEvent.touchMove(window, { touches: [{ clientY: 89 }] })
  expect(scroll()).toBe('Security')
})

it.each([{ deltaY: 1 }, { deltaX: -1 }])('waits for scrolling after wheel %o', (delta) => {
  const { current, scroll } = pinnedFaq()

  fireEvent.wheel(window, delta)
  expect(current()).toBe('FAQ')
  expect(scroll()).toBe('Security')
})

it.each(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])('tracks scrolling after %j', (key) => {
  const { scroll } = pinnedFaq()

  fireEvent.keyDown(document.body, { key })
  expect(scroll()).toBe('Security')
})

it('ignores control keys, modified shortcuts and zero-delta wheel events', () => {
  const { faq, scroll } = pinnedFaq()
  const input = faq.appendChild(document.createElement('input'))

  fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.keyDown(within(faq).getByRole('button', { expanded: true }), { key: ' ' })
  fireEvent.keyDown(document.body, { ctrlKey: true, key: 'Home' })
  fireEvent.wheel(window, { deltaX: 0, deltaY: 0 })
  expect(scroll()).toBe('FAQ')
})

it('only releases a mouse press at the scrollbar edge', () => {
  const { scroll } = pinnedFaq()

  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(980)
  fireEvent.pointerDown(document.body, { clientX: 979, pointerType: 'mouse' })
  fireEvent.pointerDown(document.body, { clientX: 980, pointerType: 'touch' })
  expect(scroll()).toBe('FAQ')
  fireEvent.pointerDown(document.body, { clientX: 980, pointerType: 'mouse' })
  expect(scroll()).toBe('Security')
})

it('releases the clicked section on history traversal without a scroll', () => {
  const { current } = pinnedFaq()

  window.dispatchEvent(new PopStateEvent('popstate'))
  expect(current()).toBe('Security')
})

it.each([
  { bottom: 2200, height: 4000, reason: 'document end' },
  { bottom: 2108, height: 4100, reason: 'footer' },
])('uses the taller viewport within eight pixels of the $reason on manual scroll', ({ bottom, height }) => {
  const { current, footer } = tallPage()

  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(height)
  vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, bottom - 200, 980, 200))
  vi.stubGlobal('scrollY', 1892)
  fireEvent.scroll(window)
  expect(current()).toBe('FAQ')
})

it('leaves the top unselected even when the entire page fits', () => {
  const { current, sync } = tallPage()

  vi.stubGlobal('innerHeight', 4000)
  sync()
  expect(current()).toBeUndefined()
})
