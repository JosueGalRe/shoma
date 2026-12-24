import { expect, test } from 'bun:test'

import { followNativeSettings } from './use-native-settings-utils'
import { updateChecker } from './use-updater-utils'

import type { UpdateCheck } from '../app-types'

const follow = async (result: UpdateCheck) => {
  const handlers = new Map<string, (event: { payload: unknown }) => void>()
  const calls: unknown[] = []

  const stop = await followNativeSettings({
    checkUpdate: () => {
      return Promise.resolve(result)
    },
    emit: (event, payload) => {
      calls.push([event, payload])

      return Promise.resolve()
    },
    listen: (event, handler) => {
      handlers.set(event, handler)

      return Promise.resolve(() => {
        handlers.delete(event)
      })
    },
    setLanguage: (language) => {
      calls.push(['language', language])
    },
    showUpdate: () => {
      calls.push('show')

      return Promise.resolve()
    },
  })

  return { calls, handlers, stop }
}

const send = async (handlers: Map<string, (event: { payload: unknown }) => void>, event: string, payload: unknown) => {
  handlers.get(event)?.({ payload })
  await Bun.sleep(0)
}

test('every check answers its own attempt, and only an update shows the window', async () => {
  const results: UpdateCheck[] = [
    { failed: false, version: null },
    { failed: true, version: null },
    { failed: false, version: '9.9.9' },
  ]

  const answered = await Promise.all(
    results.map(async (result, attempt) => {
      const { calls, handlers } = await follow(result)

      await send(handlers, 'check-update', attempt)

      return calls
    }),
  )

  expect(answered).toEqual([
    [['update-checked', { attempt: 0, failed: false, version: null }]],
    [['update-checked', { attempt: 1, failed: true, version: null }]],
    [['update-checked', { attempt: 2, failed: false, version: '9.9.9' }], 'show'],
  ])
})

test('the language chosen in the native window is stored here until it stops', async () => {
  const { calls, handlers, stop } = await follow({ failed: false, version: null })

  await send(handlers, 'set-language', 'es')
  stop()
  await send(handlers, 'set-language', 'en')

  expect(calls).toEqual([
    ['language', 'es'],
    ['language-changed', 'es'],
  ])
})

test('a language that could not be stored is not shared', async () => {
  const handlers = new Map<string, (event: { payload: unknown }) => void>()
  const emitted: string[] = []

  await followNativeSettings({
    checkUpdate: () => {
      return Promise.resolve(null)
    },
    emit: (event) => {
      emitted.push(event)

      return Promise.resolve()
    },
    listen: (event, handler) => {
      handlers.set(event, handler)

      return Promise.resolve(() => {})
    },
    setLanguage: () => {
      throw new Error('synthetic: the storage is full')
    },
    showUpdate: () => {
      return Promise.resolve()
    },
  })

  await send(handlers, 'set-language', 'es')

  expect(emitted).toEqual([])
})

test('a check that ends after a newer one does nothing, whatever it found', async () => {
  const pending: PromiseWithResolvers<{ available: boolean; version: string } | null>[] = []
  const handlers = new Map<string, (event: { payload: unknown }) => void>()
  const calls: unknown[] = []

  await followNativeSettings({
    checkUpdate: updateChecker({
      check: (options) => {
        const answer = Promise.withResolvers<{ available: boolean; version: string } | null>()

        calls.push(options)
        pending.push(answer)

        return answer.promise
      },
      onChecking: (isChecking) => {
        calls.push(isChecking)
      },
      onUpdate: ({ version }) => {
        calls.push(version)
      },
    }),
    emit: (event, payload) => {
      calls.push([event, payload])

      return Promise.resolve()
    },
    listen: (event, handler) => {
      handlers.set(event, handler)

      return Promise.resolve(() => {})
    },
    setLanguage: () => {},
    showUpdate: () => {
      calls.push('show')

      return Promise.resolve()
    },
  })

  for (const attempt of [1, 2, 3]) {
    await send(handlers, 'check-update', attempt)
  }

  calls.length = 0
  pending[2]?.resolve({ available: true, version: '9.9.9' })
  await Bun.sleep(0)

  expect(calls).toEqual(['9.9.9', false, ['update-checked', { attempt: 3, failed: false, version: '9.9.9' }], 'show'])

  calls.length = 0
  pending[0]?.resolve({ available: true, version: '9.9.9' })
  pending[1]?.reject(new Error('synthetic: no network'))
  await Bun.sleep(0)

  expect(calls).toEqual([])

  // The next one counts again
  await send(handlers, 'check-update', 4)
  pending[3]?.resolve({ available: true, version: '9.9.9' })
  await Bun.sleep(0)

  expect(calls).toEqual([
    true,
    { timeout: 30_000 },
    '9.9.9',
    false,
    ['update-checked', { attempt: 4, failed: false, version: '9.9.9' }],
    'show',
  ])
})
