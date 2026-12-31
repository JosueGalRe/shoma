import { createSignal, flush } from 'solid-js'

import { cleanup, fireEvent, screen } from '@solidjs/testing-library'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { LoomPhonePreview } from '../src/components/loom-phone-preview'

import { renderLocalized } from './render-localized'

import type { PhoneScene } from '../src/components/loom-phone-preview'

beforeEach(() => {
  vi.spyOn(console, 'warn')
  vi.spyOn(console, 'error')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  expect(console.warn).not.toHaveBeenCalled()
  expect(console.error).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})

function phone(initial: PhoneScene) {
  return renderLocalized(() => {
    const [scene, setScene] = createSignal<PhoneScene>(initial)

    return <LoomPhonePreview scene={scene()} onSceneChange={setScene} />
  })
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
  flush()
}

it('skips the other occupied role when cycling either lobby position', () => {
  phone('lobby')
  press('Primary role: Mid')
  press('Secondary role: Top')
  expect(screen.getByRole('button', { name: 'Primary role: Jungle' })).toBeDefined()
  expect(screen.getByRole('button', { name: 'Secondary role: Bot' })).toBeDefined()
})

it('keeps privacy and invitations when leaving the queue', () => {
  phone('lobby')
  fireEvent.click(screen.getByRole('switch', { name: 'Open party' }))
  flush()
  press('Invite a friend')
  press('Find match')
  press('Quit')
  expect(screen.getByText('Open party')).toBeDefined()
  expect(screen.getByRole('button', { name: 'Cancel invitation', pressed: true })).toBeDefined()
})

it('opens and dismisses party chat without leaving the lobby', () => {
  phone('lobby')
  press('Party chat')
  expect(screen.getByText('Ready to queue?')).toBeDefined()
  press('Party chat')
  expect(screen.queryByText('Ready to queue?')).toBeNull()
  expect(screen.getByRole('button', { name: 'Find match' })).toBeDefined()
})

it('counts elapsed queue time and stops the clock on quit', () => {
  vi.useFakeTimers()
  phone('lobby')
  press('Find match')
  vi.advanceTimersByTime(61_000)
  flush()
  expect(screen.getByRole('timer').textContent).toContain('01:01')
  press('Quit')
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps champion selection local to a ready check and stops counting on lock-in', () => {
  vi.useFakeTimers()

  const view = phone('match-found')

  expect(screen.queryByRole('button', { name: 'Find match' })).toBeNull()
  press('Accept')
  expect(screen.getByRole('button', { name: 'Lock in Ahri' })).toBeDefined()
  press('Jinx')
  expect(view.container.querySelector('img[src="/preview/jinx-splash.webp"]')).not.toBeNull()
  vi.advanceTimersByTime(1000)
  flush()
  expect(screen.getByRole('timer').textContent).toBe('10')
  press('Lock in Jinx')
  vi.advanceTimersByTime(1000)
  flush()
  expect(screen.getByRole('button', { name: 'Locked · Jinx' }).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('timer').textContent).toBe('10')
  expect(vi.getTimerCount()).toBe(0)
})

it('combines champion search and lane filters and clears only the search term', () => {
  phone('champ-select')
  press('Filter champions by position')
  press('Jungle')

  const search = screen.getByRole('textbox', { name: 'Search champions' })

  fireEvent.input(search, { target: { value: 'jinx' } })
  flush()
  expect(screen.getByText('No champions found')).toBeDefined()
  press('Clear search')
  expect(screen.queryByRole('button', { name: 'Jinx' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Lee Sin' })).toBeDefined()
  expect(document.activeElement).toBe(search)
})

it('collapses and reopens teams without changing the selected champion', () => {
  phone('champ-select')
  press('Hide teams')
  press('Vi')
  press('Show teams')
  expect(screen.getByRole('button', { expanded: true, name: 'Hide teams' })).toBeDefined()
  expect(screen.getByRole('button', { name: 'Lock in Vi' })).toBeDefined()
})
