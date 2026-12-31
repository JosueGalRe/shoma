import { createSignal } from 'solid-js'

import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library'
import { afterEach, expect, it, vi } from 'vitest'

import { LandingPage } from '../src/landing-page'
import { viewTransition } from '../src/view-transition'

const root = document.documentElement

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'startViewTransition')
  expect(root.dataset.vt).toBeUndefined()
})

function install(start: (commit: () => void) => void) {
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start })
}

it('updates immediately without browser support', () => {
  const update = vi.fn()

  viewTransition('hero', update)
  expect(update).toHaveBeenCalledOnce()
})

it('skips snapshots for reduced motion', () => {
  const start = vi.fn()
  const update = vi.fn()

  install(start)

  vi.stubGlobal('matchMedia', (query: string) => {
    return { matches: query === '(prefers-reduced-motion: reduce)' }
  })

  viewTransition('walkthrough', update)
  expect(start).not.toHaveBeenCalled()
  expect(update).toHaveBeenCalledOnce()
})

it('flushes the Solid DOM inside the snapshot callback and keeps the scope until finish', async () => {
  let update: () => void
  const view = render(() => {
    const [value, setValue] = createSignal('old')

    update = () => {
      setValue('new')
    }

    return <span>{value()}</span>
  })

  install((commit) => {
    expect(root.dataset.vt).toBe('hero')
    expect(view.container.textContent).toBe('old')
    commit()
    expect(view.container.textContent).toBe('new')

    return { finished: Promise.resolve(), ready: Promise.resolve() }
  })

  viewTransition('hero', () => {
    update()
  })

  expect(root.dataset.vt).toBe('hero')
  await Promise.resolve()
})

it.each(['AbortError', 'InvalidStateError'])('falls back exactly once on %s', (name) => {
  const update = vi.fn()

  install(() => {
    throw new DOMException('Skipped', name)
  })

  viewTransition('conduit', update)
  expect(update).toHaveBeenCalledOnce()
})

it('keeps the newer scope when a previous transition is interrupted', async () => {
  const update = vi.fn()
  const { promise: finished, resolve: finish } = Promise.withResolvers<void>()

  install((commit) => {
    commit()

    return { finished: Promise.resolve(), ready: Promise.reject(new DOMException('Skipped', 'AbortError')) }
  })

  viewTransition('walkthrough', update)

  install((commit) => {
    commit()

    return { finished, ready: Promise.resolve() }
  })

  viewTransition('walkthrough', update)
  await Promise.resolve()
  expect(root.dataset.vt).toBe('walkthrough')
  expect(update).toHaveBeenCalledTimes(2)
  finish()
  await finished
})

it('scopes phone actions, chapter keys and desktop panels to their own previews', async () => {
  const scopes: (string | undefined)[] = []

  install((commit) => {
    scopes.push(root.dataset.vt)
    commit()

    return { finished: Promise.resolve(), ready: Promise.resolve() }
  })

  render(() => {
    return <LandingPage />
  })

  const walkthrough = within(screen.getByRole('tabpanel'))

  fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
  fireEvent.click(walkthrough.getByRole('button', { name: 'Find match' }))
  fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key: 'ArrowDown' })
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
  fireEvent.click(screen.getByRole('button', { name: 'Devices' }))
  expect(scopes).toEqual(['hero', 'walkthrough', 'walkthrough', 'conduit', 'conduit'])
  expect(walkthrough.getByRole('button', { name: 'Accept' })).toBeDefined()
  await Promise.resolve()
})
