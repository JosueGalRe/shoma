import { flush } from 'solid-js'

import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { LandingPage } from '../src/landing-page'

beforeEach(() => {
  vi.spyOn(console, 'warn')
  vi.spyOn(console, 'error')

  render(() => {
    return <LandingPage />
  })
})

afterEach(() => {
  cleanup()
  expect(console.warn).not.toHaveBeenCalled()
  expect(console.error).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})

it('connects the header links to the corresponding sections in the main landmark', () => {
  const targets = within(screen.getByRole('banner'))
    .getAllByRole('link')
    .map((link) => {
      return link.getAttribute('href')
    })
  const main = screen.getByRole('main')

  for (const id of ['download', 'how-it-works', 'security', 'faq']) {
    expect(targets).toContain(`#${id}`)
    expect(main.querySelector(`section#${id}`)).not.toBeNull()
  }
})

it('changes only the walkthrough phone when a chapter is selected', () => {
  const phone = within(screen.getByRole('tabpanel', { name: /Lobby/ }))

  expect(phone.getByRole('button', { name: 'Find match' })).toBeDefined()
  fireEvent.click(screen.getByRole('tab', { name: /Champ Select/ }))
  flush()
  expect(screen.getByRole('tab', { name: /Champ Select/, selected: true })).toBeDefined()
  expect(phone.getByRole('button', { name: 'Lock in Jinx' })).toBeDefined()
  expect(screen.getByRole('button', { name: 'Accept' })).toBeDefined()
})

it('replays the hero ready check independently of the walkthrough and Conduit', () => {
  const hero = within(screen.getByRole('region', { name: /The League client/ }))
  const desktop = within(hero.getByRole('group', { name: 'Conduit desktop preview' }))
  const phone = within(hero.getByRole('group', { name: 'Loom phone preview' }))

  fireEvent.click(desktop.getByRole('button', { name: 'Settings' }))
  flush()

  for (const name of ['Decline', 'Find match', 'Accept']) {
    fireEvent.click(phone.getByRole('button', { name }))
    flush()
  }

  expect(phone.getByRole('button', { name: 'Lock in Jinx' })).toBeDefined()
  expect(desktop.getByRole('button', { expanded: true, name: 'Settings' })).toBeDefined()
  expect(screen.getByRole('tab', { name: /Lobby/, selected: true })).toBeDefined()
})

it('returns to the lobby chapter when backing out of the walkthrough pick', () => {
  const phone = within(screen.getByRole('tabpanel'))

  fireEvent.click(screen.getByRole('tab', { name: /Ready Check/ }))
  flush()
  fireEvent.click(phone.getByRole('button', { name: 'Accept' }))
  flush()
  expect(screen.getByRole('tab', { name: /Champ Select/, selected: true })).toBeDefined()
  fireEvent.click(phone.getByRole('button', { name: 'Back to lobby' }))
  flush()
  expect(screen.getByRole('tab', { name: /Lobby/, selected: true })).toBeDefined()
  expect(phone.getByRole('button', { name: 'Find match' })).toBeDefined()
})

it('moves the active chapter when the phone starts matchmaking', () => {
  fireEvent.click(screen.getByRole('button', { name: 'Find match' }))
  flush()
  expect(screen.getByRole('tab', { name: /02 · Queue/, selected: true })).toBeDefined()
  expect(screen.getByRole('button', { name: 'Quit' })).toBeDefined()
})

it('moves keyboard focus and selection together across chapter boundaries', () => {
  fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key: 'ArrowUp' })
  flush()
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Champ Select/, selected: true }))
})

it('opens the associated FAQ answer and closes the previous one', () => {
  const faq = within(screen.getByRole('region', { name: /Before you queue/ }))
  const first = faq.getByRole('button', { expanded: true })
  const question = faq.getByRole('button', { expanded: false, name: /platforms/ })
  const answer = document.getElementById(question.getAttribute('aria-controls') ?? '')

  expect(answer?.getAttribute('aria-hidden')).toBe('true')
  fireEvent.click(question)
  flush()
  expect(first.getAttribute('aria-expanded')).toBe('false')
  expect(question.getAttribute('aria-expanded')).toBe('true')
  expect(answer?.contains(faq.getByText(/Conduit runs on Windows/))).toBe(true)
  expect(answer?.getAttribute('aria-hidden')).toBe('false')
})

it('collapses an open question on a second press', () => {
  const question = screen.getByRole('button', { expanded: true })

  fireEvent.click(question)
  flush()
  expect(question.getAttribute('aria-expanded')).toBe('false')
})

it('offers both release assets, the source repository and Loom in the download panel', () => {
  const card = within(screen.getByRole('region', { name: /Install Conduit/ }))
  const github = 'https://github.com/JosueGalRe/shoma'
  const release = `${github}/releases/download/conduit-v0.4.0/Shoma.Conduit_0.4.0`

  expect(card.getByRole('link', { name: 'Download for Windows' }).getAttribute('href')).toBe(`${release}_x64-setup.exe`)
  expect(card.getByRole('link', { name: 'Download for macOS' }).getAttribute('href')).toBe(`${release}_aarch64.dmg`)
  expect(card.getByRole('link', { name: 'Inspect source on GitHub' }).getAttribute('href')).toBe(github)
  expect(card.getByRole('link', { name: 'app.shoma.lol' }).getAttribute('href')).toBe('https://app.shoma.lol')
})
