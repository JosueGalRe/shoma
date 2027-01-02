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

test('repeated switch notifications set the requested state', async () => {
  const { useDebugMode } = await import('./debug')
  const [enabled, setDebugMode] = useDebugMode()

  setDebugMode(true)
  setDebugMode(true)

  expect(enabled()).toBe(true)
  expect(localStorage.getItem('shoma-debug')).toBe('true')
})

test('persists the new flag even when history updates are blocked', async () => {
  history.replaceState(null, '', '/?debug=true')

  const { useDebugMode } = await import('./debug')
  const [enabled, toggle] = useDebugMode()

  vi.spyOn(history, 'replaceState').mockImplementation(() => {
    throw new DOMException('History blocked', 'SecurityError')
  })

  toggle()

  expect(enabled()).toBe(false)
  expect(localStorage.getItem('shoma-debug')).toBe('false')
})

test.each([new DOMException('Storage blocked', 'SecurityError'), new Error('Restricted')])(
  'keeps diagnostics usable when storage throws %s',
  async (error) => {
    const { useDebugMode } = await import('./debug')
    const [enabled, toggle] = useDebugMode()

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw error
    })

    toggle()

    expect(enabled()).toBe(true)
  },
)

test('both consumers and console methods switch immediately without reloading', async () => {
  const reload = vi.fn()

  vi.stubGlobal('location', { href: location.href, reload })

  const { useDebugMode } = await import('./debug')
  const { createLogger } = await import('./logger')
  const logger = createLogger('lcu')
  const [first, toggleFirst] = useDebugMode()
  const [second, toggleSecond] = useDebugMode()
  const log = vi.spyOn(console, 'debug').mockImplementation(() => {})
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})

  expect(first()).toBe(false)
  toggleFirst()
  logger.debug('request')
  logger.error('timeout')
  expect(second()).toBe(true)
  expect(localStorage.getItem('shoma-debug')).toBe('true')

  toggleSecond()
  logger.debug('request')
  logger.error('timeout')
  expect(first()).toBe(false)
  expect(localStorage.getItem('shoma-debug')).toBe('false')
  expect(log.mock.calls).toEqual([[expect.stringContaining('request')]])
  expect(error.mock.calls).toEqual([[expect.stringContaining('timeout')]])
  expect(reload).not.toHaveBeenCalled()
})
