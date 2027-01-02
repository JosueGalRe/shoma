import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
  localStorage.removeItem('shoma-debug')
  history.replaceState(null, '', '/')
})

test.each([
  ['?debug', true],
  ['?debug=true', true],
  ['?debug=false', false],
  ['?debug=0', false],
] as const)('%s overrides the stored flag until toggled', async (search, expected) => {
  localStorage.setItem('shoma-debug', String(!expected))
  history.replaceState({ screen: 'lobby' }, '', `/${search}&sim=1#settings`)

  const { useDebugMode } = await import('./debug')
  const [enabled, toggle] = useDebugMode()

  expect(enabled()).toBe(expected)
  expect(localStorage.getItem('shoma-debug')).toBe(String(!expected))

  toggle()

  expect(location.search).toBe('?sim=1')
  expect(location.hash).toBe('#settings')
  expect(history.state).toEqual({ screen: 'lobby' })
})

test('reads a persisted debug flag without a URL override', async () => {
  localStorage.setItem('shoma-debug', 'true')

  const { useDebugMode } = await import('./debug')
  const [enabled] = useDebugMode()

  expect(enabled()).toBe(true)
})

test('leaves a matching override added by navigation intact', async () => {
  const { useDebugMode } = await import('./debug')
  const [, toggle] = useDebugMode()

  history.replaceState(null, '', '/?debug=true')
  toggle()

  expect(location.search).toBe('?debug=true')
})

test('keeps diagnostics usable when the browser blocks storage writes', async () => {
  const { useDebugMode } = await import('./debug')
  const [enabled, toggle] = useDebugMode()

  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage blocked', 'SecurityError')
  })

  toggle()

  expect(enabled()).toBe(true)
})

test('both consumers and console methods switch immediately without reloading', async () => {
  const reload = vi.fn()

  vi.stubGlobal('location', { href: location.href, reload })

  const { debugError, debugLog, useDebugMode } = await import('./debug')
  const [first, toggleFirst] = useDebugMode()
  const [second, toggleSecond] = useDebugMode()
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})

  expect(first()).toBe(false)
  toggleFirst()
  debugLog('request', 1)
  debugError('timeout', 1)
  expect(second()).toBe(true)
  expect(localStorage.getItem('shoma-debug')).toBe('true')

  toggleSecond()
  debugLog('request', 2)
  debugError('timeout', 2)
  expect(first()).toBe(false)
  expect(localStorage.getItem('shoma-debug')).toBe('false')
  expect(log.mock.calls).toEqual([['request', 1]])
  expect(error.mock.calls).toEqual([['timeout', 1]])
  expect(reload).not.toHaveBeenCalled()
})
