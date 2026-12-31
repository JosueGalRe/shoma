import { flush } from 'solid-js'

import { cleanup, fireEvent, screen } from '@solidjs/testing-library'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { renderLocalized } from '../../tests/render-localized'

import { ConduitWindowPreview } from './conduit-window-preview'

beforeEach(() => {
  vi.spyOn(console, 'warn')
  vi.spyOn(console, 'error')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  expect(console.warn).not.toHaveBeenCalled()
  expect(console.error).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})

function preview() {
  return renderLocalized(() => {
    return <ConduitWindowPreview />
  })
}

it('shows the connected Conduit window with both ways to pair', () => {
  preview()

  for (const label of ['Sho’ma', 'Connection code', '482 917', 'Scan with the app', 'Relay connected', 'LoL connected']) {
    expect(screen.getByText(label)).toBeDefined()
  }

  for (const name of ['Settings', 'Close', 'Copy code', 'Devices']) {
    expect(screen.getByRole('button', { name })).toBeDefined()
  }

  expect(screen.getByRole('img', { name: 'QR code to connect your phone' }).getAttribute('viewBox')).toBe('0 0 160 160')
  expect(screen.queryByRole('status')).toBeNull()
})

it('copies the six digits without spaces and resets feedback after two seconds', async () => {
  vi.useFakeTimers()

  const writeText = vi.fn().mockResolvedValue(undefined)

  vi.stubGlobal('navigator', { clipboard: { writeText } })
  preview()

  const button = screen.getByRole('button', { name: 'Copy code' })

  fireEvent.click(button)
  await vi.advanceTimersByTimeAsync(1999)
  flush()
  expect(writeText).toHaveBeenCalledWith('482917')
  expect(button.textContent).toBe('Copied!')
  vi.advanceTimersByTime(1)
  flush()
  expect(button.textContent).toBe('Copy code')
})

it('reports denied clipboard access and clears the pending reset on unmount', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new DOMException('Denied')) } })

  const view = preview()

  fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
  await vi.advanceTimersByTimeAsync(0)
  flush()
  expect(screen.getByRole('button', { name: 'Not copied' })).toBeDefined()
  view.unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('switches between Settings and Devices, then restores focus on Close', () => {
  preview()

  const settings = screen.getByRole('button', { name: 'Settings' })
  const devices = screen.getByRole('button', { name: 'Devices' })

  fireEvent.click(settings)
  flush()
  expect(screen.getByRole('status').textContent).toContain('English')
  fireEvent.click(devices)
  flush()
  expect(settings.getAttribute('aria-expanded')).toBe('false')
  expect(devices.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByRole('status').textContent).toContain('No authorized devices.')
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  flush()
  expect(screen.queryByRole('status')).toBeNull()
  expect(document.activeElement).toBe(devices)
})

it('dismisses Settings with Escape', () => {
  preview()

  const settings = screen.getByRole('button', { name: 'Settings' })

  fireEvent.click(settings)
  flush()
  expect(settings.getAttribute('aria-expanded')).toBe('true')
  fireEvent.keyDown(settings, { key: 'Escape' })
  flush()
  expect(settings.getAttribute('aria-expanded')).toBe('false')
})
