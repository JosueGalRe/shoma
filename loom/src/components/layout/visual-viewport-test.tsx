import { flush } from 'solid-js'

import { cleanup, render } from '@solidjs/testing-library'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AppShell } from './app-shell'
import { onCompactViewport, trackVisualViewport } from './visual-viewport'

const { style } = document.documentElement

function mount() {
  const viewport = Object.assign(new EventTarget(), { height: 900, offsetTop: 0, scale: 1 })

  vi.stubGlobal('visualViewport', viewport)

  render(() => {
    return (
      <AppShell>
        <input />
      </AppShell>
    )
  })

  flush()

  return viewport
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('innerHeight', 900)

  vi.stubGlobal('matchMedia', () => {
    return Object.assign(new EventTarget(), { matches: false })
  })

  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('restores the full shell when Back dismisses the keyboard without blurring the field', () => {
  const viewport = mount()
  const field = document.querySelector('input')

  expect(style.getPropertyValue('--app-height')).toBe('900px')
  field?.focus()
  viewport.height = 500
  viewport.dispatchEvent(new Event('resize'))
  vi.advanceTimersToNextFrame()
  expect(style.getPropertyValue('--app-height')).toBe('500px')

  viewport.offsetTop = 60
  viewport.dispatchEvent(new Event('scroll'))
  vi.advanceTimersToNextFrame()
  expect(style.getPropertyValue('--app-top')).toBe('60px')

  viewport.height = 900
  viewport.dispatchEvent(new Event('resize'))
  vi.advanceTimersToNextFrame()
  expect(style.getPropertyValue('--app-height')).toBe('900px')
  expect(style.getPropertyValue('--app-top')).toBe('')
  expect(globalThis.scrollTo).toHaveBeenCalledWith(0, 0)
  expect(document.activeElement).toBe(field)
})

test('writes only the last height in a frame and skips unchanged heights', () => {
  const viewport = mount()
  const write = vi.spyOn(style, 'setProperty')

  viewport.height = 600
  viewport.dispatchEvent(new Event('resize'))
  viewport.height = 450
  viewport.dispatchEvent(new Event('resize'))
  vi.advanceTimersToNextFrame()
  viewport.dispatchEvent(new Event('resize'))
  vi.advanceTimersToNextFrame()

  expect(write.mock.calls).toEqual([['--app-height', '450px']])
})

test('leaves CSS in control when there is no visual viewport', () => {
  vi.stubGlobal('visualViewport', null)
  trackVisualViewport()
  globalThis.dispatchEvent(new Event('resize'))
  vi.advanceTimersToNextFrame()
  expect(style.getPropertyValue('--app-height')).toBe('')
})

test('enters compact mode once per crossing of the app height threshold', () => {
  const viewport = mount()
  const enter = vi.fn()
  const disconnect = vi.fn()
  let measure: () => void

  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect = disconnect

      constructor(notify: (entries: { contentRect: { height: number } }[]) => void) {
        measure = () => {
          notify([{ contentRect: { height: Number.parseFloat(style.getPropertyValue('--app-height')) } }])
        }
      }

      observe(target: Element) {
        expect(target).toBe(document.body)
      }
    },
  )

  const stop = onCompactViewport(enter)

  function resize(height: number) {
    viewport.height = height
    viewport.dispatchEvent(new Event('resize'))
    vi.advanceTimersToNextFrame()
    measure()
  }

  resize(500)
  expect(enter).toHaveBeenCalledOnce()
  resize(400)
  resize(501)
  expect(enter).toHaveBeenCalledOnce()
  resize(500)
  expect(enter).toHaveBeenCalledTimes(2)
  stop()
  expect(disconnect).toHaveBeenCalledOnce()
})

test.each(['resize', 'orientationchange', 'focusout', 'blur'])('recovers a missed viewport update on %s', (event) => {
  const viewport = mount()

  viewport.height = 557
  globalThis.dispatchEvent(new Event(event))
  vi.advanceTimersToNextFrame()
  expect(style.getPropertyValue('--app-height')).toBe('557px')
})

test('unmount cancels pending work and detaches viewport and window listeners', () => {
  const viewport = mount()

  viewport.height = 500
  viewport.dispatchEvent(new Event('resize'))
  cleanup()

  const schedule = vi.spyOn(globalThis, 'requestAnimationFrame')

  for (const event of ['resize', 'scroll']) {
    viewport.dispatchEvent(new Event(event))
  }

  for (const event of ['resize', 'orientationchange', 'focusout', 'blur']) {
    globalThis.dispatchEvent(new Event(event))
  }

  vi.advanceTimersToNextFrame()
  expect(schedule).not.toHaveBeenCalled()
  expect(style.getPropertyValue('--app-height')).toBe('')
})
