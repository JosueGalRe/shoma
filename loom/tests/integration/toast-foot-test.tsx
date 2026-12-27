import { act } from 'react'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { ToastProvider } from '@shoma/ui/toast'
import { createToastFoot, sheetFoot } from '@shoma/ui/toast-foot'
import { useToast } from '@shoma/ui/use-toast'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const foot = createToastFoot('--test-foot')
// Where the toasts were moved at once, instead of gliding there
let moves: string[] = []
let observers: { box?: string; element?: Element; notify: () => void }[] = []

class FakeResizeObserver {
  readonly #entry: (typeof observers)[number]

  constructor(notify: () => void) {
    this.#entry = { notify }
  }

  disconnect() {
    observers = observers.filter((entry) => {
      return entry !== this.#entry
    })
  }

  observe(element: Element, { box = 'content-box' }: ResizeObserverOptions = {}) {
    this.#entry.box = box
    this.#entry.element = element
    observers.push(this.#entry)
  }
}

function readFoot(): string {
  return document.documentElement.style.getPropertyValue('--test-foot')
}

function readGlide(): string {
  return document.documentElement.style.getPropertyValue('--toast-glide')
}

beforeEach(() => {
  moves = []
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function read(this: HTMLElement) {
    if (this === document.documentElement) {
      moves.push(`${readFoot()} in ${readGlide()}`)

      return 0
    }

    return Number(this.dataset.height)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('adds up what is at the bottom, and moves the toasts with it as it grows or is animated', async () => {
  const root = createRoot(document.createElement('div'))
  const animations: Animation[] = []
  const render = async (heights: number[]) => {
    moves = []
    await act(async () => {
      root.render(
        heights.map((height, index) => {
          return <div key={index} ref={foot} data-height={height} />
        }),
      )
    })
    observers.forEach(({ notify }) => {
      notify()
    })
  }

  HTMLElement.prototype.getAnimations = () => {
    return animations
  }

  await render([48, 80])
  expect(readFoot()).toBe('128px')

  // An error opens over the button
  await render([48, 106])
  expect(readFoot()).toBe('154px')
  expect(moves).toEqual(['154px in 0s'])
  expect(readGlide()).toBe('')

  // Its button goes at once: they glide after it
  await render([48, 40])
  expect(readFoot()).toBe('88px')
  expect(moves).toEqual([])

  // The teams close, frame by frame
  animations.push(Object.create(null))
  await render([48, 20])
  expect(moves).toEqual(['68px in 0s'])
  await render([48, 0])
  expect(moves).toEqual(['48px in 0s'])
  animations.pop()

  await act(async () => {
    root.unmount()
  })
  expect(readFoot()).toBe('0px')
  expect(moves).toEqual(['48px in 0s'])
  expect(observers).toEqual([])
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
})

test('follows a footer that only loses padding, as over an open keyboard', async () => {
  const root = createRoot(document.createElement('div'))
  const render = async (height: number) => {
    await act(async () => {
      root.render(<div ref={foot} data-height={height} />)
    })
  }

  HTMLElement.prototype.getAnimations = () => {
    return []
  }

  await render(80)
  await render(64)
  // Its content is as tall as before
  observers.forEach(({ box, notify }) => {
    if (box === 'border-box') {
      notify()
    }
  })
  expect(readFoot()).toBe('64px')

  await act(async () => {
    root.unmount()
  })
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
})

test('glides from a screen to the next, and with a sheet that slides in', async () => {
  const root = createRoot(document.createElement('div'))
  const show = async (key: string, ref: typeof foot, height: number) => {
    await act(async () => {
      root.render(<div key={key} ref={ref} data-height={height} />)
    })
  }

  await show('lobby', foot, 120)
  moves = []
  const write = vi.spyOn(document.documentElement.style, 'setProperty')

  // Never through none at all
  await show('picker', foot, 80)
  expect(write.mock.calls).toEqual([['--test-foot', '80px']])
  expect(moves).toEqual([])

  await show('taller', foot, 100)
  expect(moves).toEqual(['100px in 0s'])

  await show('sheet', sheetFoot, 90)
  expect(document.documentElement.style.getPropertyValue('--toast-sheet-foot')).toBe('90px')
  expect(moves).toEqual(['100px in 0s'])
  await act(async () => {
    root.unmount()
  })
})

test('tells the height of the toast that shows, not of the one it replaced, and nothing without any', async () => {
  let toast: ReturnType<typeof useToast> | undefined

  function Screen() {
    toast = useToast()

    return null
  }

  const readHeight = () => {
    return document.documentElement.style.getPropertyValue('--toast-height') || '0px'
  }
  const root = createRoot(document.body.appendChild(document.createElement('div')))

  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(54)
  await act(async () => {
    root.render(
      <ToastProvider closeLabel="Close">
        <Screen />
      </ToastProvider>,
    )
  })
  expect(readHeight()).toBe('0px')

  let first = ''
  let second = ''

  await act(async () => {
    first = toast?.add({ title: 'One', type: 'info' }) ?? ''
  })
  expect(readHeight()).toBe('54px')

  await act(async () => {
    second = toast?.add({ title: 'Two', type: 'info' }) ?? ''
  })
  expect(readHeight()).toBe('54px')

  await act(async () => {
    toast?.close(first)
    toast?.close(second)
  })
  expect(readHeight()).toBe('0px')

  act(() => {
    root.unmount()
  })
})

test('goes down to the foot of a full-height sheet from when it opens to when it closes, and no other', async () => {
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const render = async (tall: boolean, short: boolean, over = false) => {
    await act(async () => {
      root.render(
        <>
          <BottomSheet fullHeight open={tall} title="Tall" onOpenChange={() => {}}>
            <p />
          </BottomSheet>

          <BottomSheet fullHeight open={over} title="Over" onOpenChange={() => {}}>
            <p />
          </BottomSheet>

          <BottomSheet open={short} title="Short" onOpenChange={() => {}}>
            <p />
          </BottomSheet>
        </>,
      )
    })

    return document.documentElement.style.getPropertyValue('--toast-screen')
  }

  HTMLElement.prototype.getAnimations = () => {
    return []
  }

  expect(await render(false, false)).toBe('')
  expect(await render(false, true)).toBe('')
  expect(await render(true, false)).toBe('0')
  expect(await render(true, false, true)).toBe('0')
  expect(await render(true, false)).toBe('0')
  expect(await render(false, false)).toBe('')
  expect(await render(true, false)).toBe('0')
  await act(async () => {
    root.unmount()
  })
  expect(document.documentElement.style.getPropertyValue('--toast-screen')).toBe('')
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
})
