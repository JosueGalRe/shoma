import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

test('keeps the HTTP and WebSocket overrides independent', async () => {
  vi.stubEnv('VITE_LEYLINE_HTTP_BASE_URL', 'https://api.example.org')
  vi.stubEnv('VITE_LEYLINE_WS_BASE_URL', 'wss://relay.example.org')
  vi.stubEnv('VITE_OTHER', 'unused')

  const { env } = await import('./env-config')

  expect(env).toEqual({
    VITE_LEYLINE_HTTP_BASE_URL: 'https://api.example.org',
    VITE_LEYLINE_WS_BASE_URL: 'wss://relay.example.org',
  })
})

test('leaves missing URLs empty for the client defaults', async () => {
  vi.stubEnv('VITE_LEYLINE_HTTP_BASE_URL', undefined)
  vi.stubEnv('VITE_LEYLINE_WS_BASE_URL', undefined)

  const { env } = await import('./env-config')

  expect(env).toEqual({ VITE_LEYLINE_HTTP_BASE_URL: '', VITE_LEYLINE_WS_BASE_URL: '' })
})
