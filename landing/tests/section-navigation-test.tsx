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

it('jumps and moves the single diamond inside the section crossfade', () => {
  const header = page()
  const target = screen.getByRole('region', { name: /Before you queue/ })
  const scroll = vi.fn()
  const start = vi.fn((commit: () => void) => {
    expect(document.documentElement.dataset.vt).toBe('section-crossfade')
    commit()

    return { finished: Promise.resolve(), ready: Promise.resolve() }
  })

  target.scrollIntoView = scroll
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start })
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

it('tracks the section under the header on native scroll and disconnects on disposal', () => {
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

  const header = page()
  const walkthrough = document.getElementById('how-it-works')
  const security = document.getElementById('security')

  if (!walkthrough || !security) {
    throw new Error('Missing navigation targets')
  }

  expect(observe).toHaveBeenCalledWith(walkthrough)
  expect(observe).toHaveBeenCalledWith(security)

  security.getBoundingClientRect = () => {
    return new DOMRect(0, 88, 800, 600)
  }

  sync()
  flush()
  expect(header.getByRole('link', { current: 'location', name: 'Security' }).querySelector(indicator)).not.toBeNull()
  expect(location.hash).toBe('')
  cleanup()
  expect(disconnect).toHaveBeenCalledOnce()
})
