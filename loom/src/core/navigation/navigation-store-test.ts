import { flush } from 'solid-js'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSessionStore } from '@/core/state/session-store'
import { initialUiStoreState, useUiStore } from '@/core/state/ui-store'

import {
  initNavigationHistory,
  pathToScreen,
  readPairingCodeFromSearch,
  resetNavigationForTest,
  screenToPath,
  useNavigationStore,
} from './index'

describe('navigation-store', () => {
  beforeEach(() => {
    useUiStore.setState(initialUiStoreState)
    useSessionStore.getState().setConnectionCode('123456')
    globalThis.history.replaceState(null, '', '/')
    resetNavigationForTest({ pairingCode: undefined, screen: { screen: 'connect' } })
    initNavigationHistory()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('parses a single pairing code strictly and ignores duplicates', () => {
    expect(readPairingCodeFromSearch('?code=123456')).toBe('123456')
    expect(readPairingCodeFromSearch('?code=1e5')).toBe('1e5')
    expect(readPairingCodeFromSearch('?code=123456&code=654321')).toBeUndefined()
    expect(readPairingCodeFromSearch('?sim=1')).toBeUndefined()
  })

  it('maps screens and legacy paths symmetrically', () => {
    expect(screenToPath({ screen: 'connect' })).toBe('/')
    expect(screenToPath({ screen: 'lobby' })).toBe('/connected/lobby')
    expect(screenToPath({ screen: 'champ-select' })).toBe('/connected/champ-select')
    expect(pathToScreen('/connected/lobby')).toEqual({ screen: 'lobby' })
    expect(pathToScreen('/connected/champ-select')).toEqual({ screen: 'champ-select' })
    expect(pathToScreen('/unknown')).toEqual({ screen: 'connect' })
  })

  it('pushes and replaces screens while keeping the browser pathname at /', () => {
    const pushSpy = vi.spyOn(globalThis.history, 'pushState')
    const replaceSpy = vi.spyOn(globalThis.history, 'replaceState')

    useNavigationStore.getState().replaceScreen({ screen: 'lobby' })
    expect(useNavigationStore.getState().screen).toEqual({ screen: 'lobby' })
    expect(globalThis.location.pathname).toBe('/')

    expect(replaceSpy).toHaveBeenCalledWith(
      expect.objectContaining({ index: 0, screen: { screen: 'lobby' }, shomaNav: true, socialLevel: 0 }),
      '',
      '/',
    )

    useNavigationStore.getState().pushScreen({ screen: 'create-lobby' })
    expect(useNavigationStore.getState().screen).toEqual({ screen: 'create-lobby' })
    expect(useNavigationStore.getState().historyIndex).toBe(1)
    expect(globalThis.location.pathname).toBe('/')

    expect(pushSpy).toHaveBeenCalledWith(
      expect.objectContaining({ index: 1, screen: { screen: 'create-lobby' }, shomaNav: true, socialLevel: 0 }),
      '',
      '/',
    )
  })

  it('preserves query params like ?sim and strips ?code only when requested', () => {
    globalThis.history.replaceState(null, '', '/?sim=1&code=999888')
    resetNavigationForTest({ pairingCode: '999888', screen: { screen: 'connect' } })

    useNavigationStore.getState().pushScreen({ screen: 'connect', view: 'scan' })
    expect(globalThis.location.search).toContain('sim=1')
    expect(globalThis.location.search).toContain('code=999888')

    useNavigationStore.getState().replaceScreen({ screen: 'connect' }, { stripCode: true })
    expect(useNavigationStore.getState().pairingCode).toBeUndefined()
    expect(globalThis.location.pathname).toBe('/')
    expect(globalThis.location.search).toBe('?sim=1')
  })

  it('synchronizes Social and Chat levels with browser Back popstate', () => {
    useNavigationStore.getState().replaceScreen({ screen: 'lobby' })
    useNavigationStore.getState().setSocialListLevel(1)

    useUiStore.getState().setSocialOpen(true)
    useNavigationStore.getState().syncSocialHistory(1)
    expect(useNavigationStore.getState().historySocialLevel).toBe(1)
    expect(useNavigationStore.getState().historyIndex).toBe(1)

    useUiStore.getState().setOpenChat({ id: 'friend-1', kind: 'friend', open: true })
    useNavigationStore.getState().syncSocialHistory(2)
    expect(useNavigationStore.getState().historySocialLevel).toBe(2)
    expect(useNavigationStore.getState().historyIndex).toBe(2)

    // Simulate mobile Back popping Chat (2 -> 1)
    globalThis.window.dispatchEvent(
      new PopStateEvent('popstate', {
        state: { index: 1, screen: { screen: 'lobby' }, shomaNav: true, socialLevel: 1 },
      }),
    )

    expect(useUiStore.getState().openChat.open).toBe(false)
    expect(useUiStore.getState().isSocialOpen).toBe(true)
    expect(useNavigationStore.getState().historySocialLevel).toBe(1)

    // Simulate second mobile Back popping Social (1 -> 0)
    globalThis.window.dispatchEvent(
      new PopStateEvent('popstate', {
        state: { index: 0, screen: { screen: 'lobby' }, shomaNav: true, socialLevel: 0 },
      }),
    )

    expect(useUiStore.getState().isSocialOpen).toBe(false)
    expect(useNavigationStore.getState().historySocialLevel).toBe(0)
  })

  it('clamps popstate back to connect when disconnected', () => {
    useSessionStore.getState().logout()

    globalThis.window.dispatchEvent(
      new PopStateEvent('popstate', {
        state: { index: 1, screen: { screen: 'lobby' }, shomaNav: true, socialLevel: 0 },
      }),
    )

    flush()

    expect(useNavigationStore.getState().screen).toEqual({ screen: 'connect' })
    expect(useNavigationStore.state.screen).toEqual({ screen: 'connect' })
  })
})
