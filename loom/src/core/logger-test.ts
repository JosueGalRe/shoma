import { createEffect, createRoot, createSignal, flush } from 'solid-js'

import { afterEach, expect, test, vi } from 'vitest'

import { useDebugMode } from './debug'
import { clearLogs, createLogger, formatLogs } from './logger'

const [enabled, toggle] = useDebugMode()
const log = createLogger('lcu')

afterEach(() => {
  if (enabled()) {
    toggle()
  }

  localStorage.removeItem('shoma-debug')
  clearLogs()
  vi.restoreAllMocks()
})

test('skips every level and context while disabled', () => {
  const context = vi.fn(() => {
    return { status: 200 }
  })

  for (const level of ['debug', 'info', 'warn', 'error'] as const) {
    const sink = vi.spyOn(console, level).mockImplementation(() => {})

    log[level]('response', context)
    expect(sink).not.toHaveBeenCalled()
  }

  expect(context).not.toHaveBeenCalled()
  expect(formatLogs()).toBe('')
})

test('neither the live gate nor lazy context subscribes the caller to signals', () => {
  toggle()
  vi.spyOn(console, 'debug').mockImplementation(() => {})

  const [context, setContext] = createSignal({ status: 200 })
  const run = vi.fn()
  const dispose = createRoot((cleanup) => {
    createEffect(
      () => {
        run()

        if (log.enabled()) {
          log.debug('response', context)
        }
      },
      () => {},
    )

    return cleanup
  })

  try {
    flush()
    setContext({ status: 400 })
    flush()
    toggle()
    expect(run).toHaveBeenCalledTimes(1)
    expect(formatLogs()).toContain('status=200')
  } finally {
    dispose()
  }
})

test('retains only the newest 200 lines in chronological order across wraps', () => {
  toggle()
  vi.spyOn(console, 'info').mockImplementation(() => {})

  const relay = createLogger('relay')

  for (let attempt = 1; attempt <= 405; attempt++) {
    relay.info('Reconnect', () => {
      return { attempt }
    })
  }

  const lines = formatLogs().split('\n')

  expect(lines).toHaveLength(200)

  for (const [index, line] of lines.entries()) {
    expect(line).toContain(`[relay] info Reconnect attempt=${206 + index}`)
  }

  clearLogs()
  expect(formatLogs()).toBe('')
})

test('prints only the same sanitized text available for copying', () => {
  toggle()

  const sink = vi.spyOn(console, 'debug').mockImplementation(() => {})
  const secret = 'private-value'
  const payload = { message: secret, toJSON: vi.fn() }

  log.debug(`request ${secret}`)

  log.debug('request', () => {
    return {
      authorization: secret,
      body: payload,
      code: secret,
      content: [payload],
      encryptionKey: secret,
      message: secret,
      method: 'POST',
      pairingCode: 123_456,
      pairingKey: secret,
      path: `/lol-chat/v1/conversations/${secret}/messages?token=${secret}`,
      phase: secret,
      secret: payload,
      status: 123_456,
      token: secret,
    }
  })

  expect(formatLogs()).toMatch(
    /^\S+ \[Shoma\] \[lcu\] debug request method=POST path=\/lol-chat\/v1\/conversations\/:id\/messages$/,
  )

  expect(sink.mock.calls).toEqual([[formatLogs()]])
  expect(payload.toJSON).not.toHaveBeenCalled()
})

test('keeps known relay errors and drops arbitrary codes and thrown messages', () => {
  toggle()

  const sink = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const relay = createLogger('relay')

  relay.warn('Relay error', () => {
    return { code: 'invalid_token' }
  })

  relay.warn('Relay error', () => {
    return { code: 'private-value' }
  })

  relay.warn('Relay error', () => {
    throw new Error('private-value')
  })

  expect(formatLogs()).toContain('code=invalid_token')
  expect(formatLogs()).not.toContain('private-value')

  expect(sink.mock.calls).toEqual(
    formatLogs()
      .split('\n')
      .map((line) => {
        return [line]
      }),
  )
})
