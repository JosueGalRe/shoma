import { For } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { ToastProvider } from '@shoma/ui/toast'
import { createToastFoot, sheetFoot } from '@shoma/ui/toast-foot'
import { useToast } from '@shoma/ui/use-toast'
import { cleanup, render, waitFor } from '@solidjs/testing-library'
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

function readHeight(): string {
  return document.documentElement.style.getPropertyValue('--toast-height') || '0px'
}

function FootBox(props: { height: number }) {
  const ref = foot()

  return <div ref={ref} data-height={props.height} />
}

function SheetFootBox(props: { height: number }) {
  const ref = sheetFoot()

  return <div ref={ref} data-height={props.height} />
}

beforeEach(() => {
  moves = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)

  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function read(this: HTMLElement) {
    if (this === document.documentElement) {
      moves.push(`${readFoot()} in ${readGlide()}`)

      return 0
    }

    return Number(this.dataset.height)
  })
})

afterEach(async () => {
  cleanup()
  await Promise.resolve()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('adds up what is at the bottom, and moves the toasts with it as it grows or is animated', async () => {
  const [heights, setHeights] = createSignal<number[]>([])
  const animations: Animation[] = []

  render(() => {
    return (
      <For each={heights()} keyed={false}>
        {(height) => {
          return <FootBox height={height()} />
        }}
      </For>
    )
  })

  const update = (next: number[]) => {
    moves = []
    setHeights(next)
    flush()

    observers.forEach(({ notify }) => {
      notify()
    })
  }

  HTMLElement.prototype.getAnimations = () => {
    return animations
  }

  update([48, 80])
  expect(readFoot()).toBe('128px')

  // An error opens over the button
  update([48, 106])
  expect(readFoot()).toBe('154px')
  expect(moves).toEqual(['154px in 0s'])
  expect(readGlide()).toBe('')

  // Its button goes at once: they glide after it
  update([48, 40])
  expect(readFoot()).toBe('88px')
  expect(moves).toEqual([])

  // The teams close, frame by frame
  animations.push(Object.create(null))
  update([48, 20])
  expect(moves).toEqual(['68px in 0s'])
  update([48, 0])
  expect(moves).toEqual(['48px in 0s'])
  animations.pop()

  cleanup()
  await Promise.resolve()
  expect(readFoot()).toBe('0px')
  expect(moves).toEqual(['48px in 0s'])
  expect(observers).toEqual([])
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
})

test('stops measuring an inactive footer and reads its current height when reactivated in place', async () => {
  const [active, setActive] = createSignal(true)
  const [height, setHeight] = createSignal(64)
  const view = render(() => {
    const ref = foot(active)

    return <footer ref={ref} data-height={height()} />
  })
  const node = view.getByRole('contentinfo')

  flush()
  expect(readFoot()).toBe('64px')
  setActive(false)
  flush()
  await Promise.resolve()
  expect(readFoot()).toBe('0px')
  expect(observers).toHaveLength(0)
  setHeight(92)
  flush()
  expect(readFoot()).toBe('0px')
  setActive(true)
  flush()
  expect(view.getByRole('contentinfo')).toBe(node)
  expect(readFoot()).toBe('92px')
  expect(observers).toHaveLength(1)
  expect(observers[0]?.element).toBe(node)
})

test('follows a footer that only loses padding, as over an open keyboard', async () => {
  const [height, setHeight] = createSignal(80)

  HTMLElement.prototype.getAnimations = () => {
    return []
  }

  render(() => {
    return <FootBox height={height()} />
  })

  flush()

  setHeight(64)
  flush()

  // Its content is as tall as before
  observers.forEach(({ box, notify }) => {
    if (box === 'border-box') {
      notify()
    }
  })

  expect(readFoot()).toBe('64px')

  cleanup()
  await Promise.resolve()
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
})

test('glides from a screen to the next, and with a sheet that slides in', async () => {
  interface ScreenEntry {
    height: number
    key: string
    useSheet: boolean
  }

  const [screen, setScreen] = createSignal<ScreenEntry>({ height: 120, key: 'lobby', useSheet: false })

  render(() => {
    return (
      <For each={[screen()]}>
        {(entry) => {
          return entry.useSheet ? <SheetFootBox height={entry.height} /> : <FootBox height={entry.height} />
        }}
      </For>
    )
  })

  flush()

  const show = (key: string, useSheet: boolean, height: number) => {
    setScreen({ height, key, useSheet })
    flush()
  }

  moves = []

  const write = vi.spyOn(document.documentElement.style, 'setProperty')

  // Never through none at all
  show('picker', false, 80)
  await Promise.resolve()
  expect(write.mock.calls).toEqual([['--test-foot', '80px']])
  expect(moves).toEqual([])

  show('taller', false, 100)
  await Promise.resolve()
  expect(moves).toEqual(['100px in 0s'])

  show('sheet', true, 90)
  await Promise.resolve()
  expect(document.documentElement.style.getPropertyValue('--toast-sheet-foot')).toBe('90px')
  expect(moves).toEqual(['100px in 0s'])

  cleanup()
  await Promise.resolve()
})

test('tells the height of the toast that shows, not of the one it replaced, and nothing without any', async () => {
  let toast: ReturnType<typeof useToast> | undefined

  function Screen() {
    toast = useToast()

    return null
  }

  HTMLElement.prototype.getAnimations = () => {
    return []
  }

  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function read(this: HTMLElement) {
    return this.dataset.type === 'error' ? 86 : 54
  })

  render(() => {
    return (
      <ToastProvider closeLabel="Close">
        <Screen />
      </ToastProvider>
    )
  })

  flush()

  expect(readHeight()).toBe('0px')

  const first = toast?.add({ title: 'One', type: 'info' }) ?? ''

  flush()

  await waitFor(() => {
    expect(readHeight()).toBe('54px')
  })

  const second = toast?.add({ title: 'Two', type: 'error' }) ?? ''

  flush()
  await Promise.resolve()
  expect(readHeight()).toBe('54px')

  toast?.close(first)
  flush()
  await waitFor(() => {
    expect(readHeight()).toBe('86px')
  })

  toast?.close(second)
  flush()

  await waitFor(() => {
    expect(readHeight()).toBe('0px')
  })

  cleanup()
  await Promise.resolve()
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
})

test('goes down to the foot of a full-height sheet from when it opens to when it closes, and no other', async () => {
  const [state, setState] = createSignal({ over: false, short: false, tall: false })

  HTMLElement.prototype.getAnimations = () => {
    return []
  }

  render(() => {
    return (
      <>
        <BottomSheet fullHeight open={state().tall} title="Tall" onOpenChange={() => {}}>
          <p />
        </BottomSheet>

        <BottomSheet fullHeight open={state().over} title="Over" onOpenChange={() => {}}>
          <p />
        </BottomSheet>

        <BottomSheet open={state().short} title="Short" onOpenChange={() => {}}>
          <p />
        </BottomSheet>
      </>
    )
  })

  const update = (tall: boolean, short: boolean, over = false) => {
    setState({ over, short, tall })
    flush()

    return document.documentElement.style.getPropertyValue('--toast-screen')
  }

  expect(update(false, false)).toBe('')
  expect(update(false, true)).toBe('')
  expect(update(true, false)).toBe('0')
  expect(update(true, false, true)).toBe('0')
  expect(update(true, false)).toBe('0')
  expect(update(false, false)).toBe('')
  expect(update(true, false)).toBe('0')

  cleanup()
  await Promise.resolve()

  expect(document.documentElement.style.getPropertyValue('--toast-screen')).toBe('')
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
})
