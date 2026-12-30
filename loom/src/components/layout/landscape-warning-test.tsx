import { flush } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { cleanup, render } from '@solidjs/testing-library'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { i18n } from '@/i18n/config'

import { LandscapeWarning } from './landscape-warning'

let query = new EventTarget()
let screenOrientation = Object.assign(new EventTarget(), { type: '' })

// What the browser says of its window; `type` is the screen's own orientation, which older ones don't tell
function setWindow(width: number, height: number, type?: string): void {
  vi.stubGlobal('innerWidth', width)

  vi.stubGlobal('matchMedia', () => {
    return Object.assign(query, { matches: width >= height })
  })

  screenOrientation.type = type ?? ''
  vi.stubGlobal('screen', type === undefined ? {} : { orientation: screenOrientation })
}

function renderWarning(): void {
  render(() => {
    return <LandscapeWarning />
  })

  flush()
}

function isWarned(): boolean {
  return [...document.querySelectorAll('h2')].some(({ textContent }) => {
    return textContent === i18n.t('layout.rotateDeviceTitle')
  })
}

async function settle(): Promise<void> {
  flush()

  await new Promise((resolve) => {
    setTimeout(resolve, 50)
  })

  flush()
}

beforeEach(() => {
  query = new EventTarget()
  screenOrientation = Object.assign(new EventTarget(), { type: '' })
})

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

test.each<[string, [number, number, string?], boolean]>([
  ['a phone held upright', [360, 640, 'portrait-primary'], false],
  ['with its keyboard open', [360, 277, 'portrait-primary'], false],
  ['a phone on its side', [640, 360, 'landscape-primary'], true],
  ['on its other side, with its keyboard open', [640, 150, 'landscape-secondary'], true],
  ['a phone on its side that does not tell its orientation', [640, 360], true],
  ['a tablet on its side', [1180, 820, 'landscape-primary'], false],
  ['a tablet held upright, with its keyboard open', [820, 700, 'portrait-primary'], false],
  ['a desktop', [1440, 900, 'landscape-primary'], false],
  ['a small window on a desktop', [700, 500, 'landscape-primary'], true],
])('%s', (_name, size, expected) => {
  setWindow(...size)
  renderWarning()
  expect(isWarned()).toBe(expected)
})

test('stops the typing under it, and only then, with what was typed kept', () => {
  const field = document.createElement('input')

  document.body.append(field)
  setWindow(360, 640, 'portrait-primary')
  renderWarning()
  field.focus()
  field.value = 'Ahr'

  // Its keyboard opens
  setWindow(360, 277, 'portrait-primary')
  globalThis.dispatchEvent(new Event('resize'))
  flush()

  expect(document.activeElement).toBe(field)

  setWindow(708, 252, 'landscape-primary')
  screenOrientation.dispatchEvent(new Event('change'))
  flush()

  expect(isWarned()).toBe(true)
  expect(document.activeElement).toBe(document.body)
  expect(field.isConnected).toBe(true)
  expect(field.value).toBe('Ahr')

  setWindow(360, 640, 'portrait-primary')
  screenOrientation.dispatchEvent(new Event('change'))
  flush()

  expect(isWarned()).toBe(false)
  field.focus()
  expect(document.activeElement).toBe(field)
  expect(field.value).toBe('Ahr')

  // A tablet shows no warning
  setWindow(1180, 400, 'landscape-primary')
  screenOrientation.dispatchEvent(new Event('change'))
  flush()

  expect(document.activeElement).toBe(field)
})

test('also over a sheet, which stays open under it, as it was for when the phone is turned back', async () => {
  const handleOpenChange = vi.fn()

  setWindow(360, 640, 'portrait-primary')

  render(() => {
    return (
      <>
        <LandscapeWarning />

        <BottomSheet open title="Search" onOpenChange={handleOpenChange}>
          <input aria-label="Name" value="Ahr" />
        </BottomSheet>
      </>
    )
  })

  await settle()

  const field = document.querySelector('input')

  field?.focus()
  expect(document.activeElement).toBe(field)
  setWindow(708, 252, 'landscape-primary')
  screenOrientation.dispatchEvent(new Event('change'))
  await settle()

  const warning = [...document.querySelectorAll('h2')].find(({ textContent }) => {
    return textContent === i18n.t('layout.rotateDeviceTitle')
  })?.parentElement

  // Out of the app's own layers, like the sheet
  expect(warning?.parentElement).toBe(document.body)
  expect(warning?.closest('[inert], [aria-hidden="true"]')).toBeNull()
  expect(document.activeElement).not.toBe(field)

  // A tap on it doesn't reach the sheet
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    warning?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
  }

  await settle()
  expect(handleOpenChange).not.toHaveBeenCalled()

  setWindow(360, 640, 'portrait-primary')
  screenOrientation.dispatchEvent(new Event('change'))
  await settle()
  expect(isWarned()).toBe(false)
  expect(document.querySelector('[role="dialog"] input')).toBe(field)
  expect(field?.value).toBe('Ahr')
  // Its keyboard doesn't open by itself
  expect(document.activeElement).not.toBe(field)
})

test('follows the keyboard and the turns of the phone, also with the keyboard open', () => {
  setWindow(360, 640, 'portrait-primary')
  renderWarning()

  setWindow(360, 277, 'portrait-primary')
  globalThis.dispatchEvent(new Event('resize'))
  query.dispatchEvent(new Event('change'))
  flush()

  expect(isWarned()).toBe(false)

  // The window's size first, the screen's orientation later
  setWindow(640, 150, 'portrait-primary')
  globalThis.dispatchEvent(new Event('resize'))
  flush()

  screenOrientation.type = 'landscape-primary'
  screenOrientation.dispatchEvent(new Event('change'))
  flush()

  expect(isWarned()).toBe(true)

  setWindow(360, 640, 'portrait-primary')
  screenOrientation.dispatchEvent(new Event('change'))
  flush()

  expect(isWarned()).toBe(false)
})
