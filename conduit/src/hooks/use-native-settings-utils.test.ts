import { expect, test } from 'bun:test'

import { followNativeSettings, NATIVE_SETTINGS_EVENTS } from './use-native-settings-utils'

const follow = async (stored: [string, string][] = [], setLanguage?: () => void) => {
  const handlers = new Map<string, (event: { payload: unknown }) => void>()
  const storage = new Map(stored)
  const calls: unknown[] = []

  const stop = await followNativeSettings({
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
    setLanguage:
      setLanguage ??
      ((language) => {
        calls.push(['language', language])
      }),
    storage: {
      getItem: (key) => {
        return storage.get(key) ?? null
      },
      setItem: (key, value) => {
        storage.set(key, value)
      },
    },
  })

  const send = async (event: string, payload: unknown) => {
    handlers.get(event)?.({ payload })
    await Bun.sleep(0)
  }

  return { calls, handlers, send, stop, storage }
}

test('the app is told of every event listened for, or they would wait forever', async () => {
  const { handlers } = await follow()

  expect([...handlers.keys()]).toEqual(NATIVE_SETTINGS_EVENTS)
})

test('the language chosen in the native window is stored here until it stops', async () => {
  const { calls, send, stop } = await follow()

  await send('set-language', 'es')
  stop()
  await send('set-language', 'en')

  expect(calls).toEqual([
    ['language', 'es'],
    ['language-changed', 'es'],
  ])
})

test('a language that could not be stored is not shared', async () => {
  const { calls, send } = await follow([], () => {
    throw new Error('synthetic: the storage is full')
  })

  await send('set-language', 'es')

  expect(calls).toEqual([])
})

test('an update is wanted unless the user left that same version for later', async () => {
  // As the classic window stores it
  const { calls, send, storage } = await follow([['conduit-dismissed-version', '9.9.8']])

  await send('update-found', { check: 1, version: '9.9.8' })

  expect(calls).toEqual([])

  // The same version from two checks: each answer says which one it's for
  await send('update-found', { check: 2, version: '9.9.9' })
  await send('update-found', { check: 3, version: '9.9.9' })

  expect(calls).toEqual([
    ['update-wanted', { check: 2, version: '9.9.9' }],
    ['update-wanted', { check: 3, version: '9.9.9' }],
  ])

  await send('dismiss-update', '9.9.9')
  await send('update-found', { check: 4, version: '9.9.9' })

  expect(calls).toHaveLength(2)
  expect(storage.get('conduit-dismissed-version')).toBe('9.9.9')
})
