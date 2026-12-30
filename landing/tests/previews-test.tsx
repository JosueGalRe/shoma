import { createSignal, flush } from 'solid-js'

import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library'
import { afterEach, expect, it, vi } from 'vitest'

import { LoomPhonePreview } from '../src/components/loom-phone-preview'

import type { PhoneScene } from '../src/components/loom-phone-preview'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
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
