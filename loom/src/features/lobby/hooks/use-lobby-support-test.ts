import { createRoot, createSignal, flush } from 'solid-js'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useLobbyGracePeriod } from './use-lobby-support'

let dispose: (() => void) | null = null
let setSearchingSignal: ((next: boolean) => void) | null = null
let graceAccessor: (() => boolean) | null = null

function renderHook(isSearching: boolean): void {
  if (!setSearchingSignal) {
    createRoot((stop) => {
      dispose = stop

      const [searching, setSearching] = createSignal(isSearching)

      setSearchingSignal = setSearching
      graceAccessor = useLobbyGracePeriod(searching)
    })

    flush()

    return
  }

  setSearchingSignal(isSearching)
  flush()
}

function readResult(): boolean {
  if (!graceAccessor) {
    throw new Error('useLobbyGracePeriod did not initialize')
  }

  return graceAccessor()
}

describe('useLobbyGracePeriod', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    dispose?.()
    dispose = null
    setSearchingSignal = null
    graceAccessor = null
    vi.useRealTimers()
  })

  it('stays inactive while searching', () => {
    renderHook(true)

    vi.advanceTimersByTime(1000)
    flush()

    expect(readResult()).toBe(false)
  })

  it('activates when the search stops and expires after the grace period', () => {
    renderHook(true)

    vi.advanceTimersByTime(1000)
    flush()

    renderHook(false)

    vi.advanceTimersByTime(500)
    flush()

    expect(readResult()).toBe(true)

    vi.advanceTimersByTime(3000)
    flush()

    expect(readResult()).toBe(false)
  })

  it('activates on the very update where the search stops', () => {
    renderHook(true)

    vi.advanceTimersByTime(1000)
    flush()

    renderHook(false)

    expect(readResult()).toBe(true)
  })

  it('deactivates on the very update where the search resumes mid-grace', () => {
    renderHook(true)
    renderHook(false)

    vi.advanceTimersByTime(500)
    flush()

    expect(readResult()).toBe(true)

    renderHook(true)

    expect(readResult()).toBe(false)
  })

  it('does not activate when never searching', () => {
    renderHook(false)

    vi.advanceTimersByTime(1000)
    flush()

    expect(readResult()).toBe(false)
  })
})
