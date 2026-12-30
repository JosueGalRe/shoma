import { createSignal, flush } from 'solid-js'

import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library'
import { afterEach, expect, it, vi } from 'vitest'

import { ConduitWindowPreview } from '../src/components/conduit-window-preview'
import { LoomPhonePreview } from '../src/components/loom-phone-preview'

import type { PhoneScene } from '../src/components/loom-phone-preview'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('shows the Conduit pairing window and connection status', () => {
  render(() => {
    return <ConduitWindowPreview />
  })

  for (const label of ['Sho’ma', 'Pairing code', '482 917', 'Scan from your phone', 'Relay', 'League Client', 'Devices']) {
    expect(screen.getByText(label)).toBeDefined()
  }
})

it('copies the six digits without spaces and clears feedback on unmount', async () => {
  vi.useFakeTimers()

  const writeText = vi.fn().mockResolvedValue(undefined)

  vi.stubGlobal('navigator', { clipboard: { writeText } })

  const view = render(() => {
    return <ConduitWindowPreview />
  })

  fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
  await vi.advanceTimersByTimeAsync(0)
  flush()
  expect(writeText).toHaveBeenCalledWith('482917')
  expect(screen.getByRole('button', { name: 'Copied' })).toBeDefined()
  view.unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps champion selection local to a ready check', () => {
  const warnings = vi.spyOn(console, 'warn')
  const errors = vi.spyOn(console, 'error')

  render(() => {
    const [scene, setScene] = createSignal<PhoneScene>('match-found')

    return <LoomPhonePreview scene={scene()} onSceneChange={setScene} />
  })

  fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
  flush()
  fireEvent.click(screen.getByRole('button', { name: /Jinx/ }))
  flush()
  fireEvent.click(screen.getByRole('button', { name: 'Lock in Jinx' }))
  flush()
  expect(screen.getByRole('button', { name: 'Locked · Jinx' }).hasAttribute('disabled')).toBe(true)
  expect(warnings).not.toHaveBeenCalled()
  expect(errors).not.toHaveBeenCalled()
})
