import { afterEach, beforeEach, expect, type Mock, spyOn, test } from 'bun:test'

import { createPreferences, type Preference, type Preferences } from './preferences-utils'

const KEYS = { dismissedVersion: 'conduit-dismissed-version', language: 'conduit-language' }
const NOTHING: Preferences = { dismissedVersion: null, language: null }

let logged: Mock<typeof console.error>

beforeEach(() => {
  logged = spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  logged.mockRestore()
})

/** An app whose file has `file`, that keeps the newest of each preference as `preferences.rs` does */
const startApp = (file: Partial<Preferences> = {}) => {
  const calls: Preferences[] = []
  const app = { calls, file: { ...NOTHING, ...file }, isBlocked: false }

  const importAll = (webview: Preferences) => {
    app.calls.push(webview)

    if (app.isBlocked) {
      return Promise.reject(new Error('synthetic: the disk is full'))
    }

    for (const preference of ['dismissedVersion', 'language'] as const) {
      const [mine, theirs] = [app.file[preference], webview[preference]]

      if (theirs && (!mine || theirs.at > mine.at)) {
        app.file[preference] = theirs
      }
    }

    return Promise.resolve({ ...app.file })
  }

  return { app, importAll }
}

/** The webview's storage, which outlives it. `broken` names what throws: a method, both, or the storage itself. */
const startStorage = (stored: [string, string][] = []) => {
  const values = new Map(stored)
  const broken = new Set<'getItem' | 'setItem' | 'storage'>()

  const check = (what: 'getItem' | 'setItem' | 'storage') => {
    if (broken.has(what)) {
      throw new Error('synthetic: no storage')
    }
  }

  const storage = () => {
    check('storage')

    return {
      getItem: (key: string) => {
        check('getItem')

        return values.get(key) ?? null
      },
      setItem: (key: string, value: string) => {
        check('setItem')
        values.set(key, value)
      },
    }
  }

  return { broken, storage, values }
}

const cases: [Preference, string, string][] = [
  ['language', 'es', 'en'],
  ['dismissedVersion', '0.3.1', '0.3.2'],
]

test('the app gets only what the user chose, and leaves it here', async () => {
  const { app, importAll } = startApp()
  const { storage, values } = startStorage()

  await createPreferences({ importAll, storage }).sharePreferences()

  expect(app.calls).toEqual([NOTHING])
  expect(values.size).toBe(0)

  values.set(KEYS.language, 'es')
  values.set(KEYS.dismissedVersion, '0.3.1')
  await createPreferences({ importAll, storage }).sharePreferences()

  expect(app.file).toEqual({ dismissedVersion: { at: 0, value: '0.3.1' }, language: { at: 0, value: 'es' } })
  expect(values.get(KEYS.language)).toBe('es')
  expect(values.get(KEYS.dismissedVersion)).toBe('0.3.1')
})

test.each(cases)(
  'a choice of %s the app could not take goes again, and being up to date is no choice',
  async (key, old, last) => {
    const { app, importAll } = startApp({ [key]: { at: 5, value: last } })
    const { storage, values } = startStorage([
      [KEYS[key], old],
      [`${KEYS[key]}-chosen`, `1 ${old}`],
    ])

    // What was chosen in the native window keeps its time
    await createPreferences({ importAll, storage }).sharePreferences()
    await createPreferences({ importAll, storage }).sharePreferences()
    expect(values.get(KEYS[key])).toBe(last)
    expect(app.calls.at(-1)?.[key]).toEqual({ at: 5, value: last })

    // Back to the old one, which only stays here
    app.isBlocked = true
    await createPreferences({ importAll, storage }).choosePreference(key, old)
    expect(app.file[key]).toEqual({ at: 5, value: last })
    app.isBlocked = false

    const beforeIt = structuredClone(app.file)
    const again = createPreferences({ importAll, storage })

    await again.sharePreferences()
    expect(app.file[key]?.value).toBe(old)
    expect(again.readPreference(key)?.value).toBe(old)

    // Unless something was chosen in the native window after that
    values.set(`${KEYS[key]}-chosen`, `6 ${old}`)
    app.file = { ...beforeIt, [key]: { at: 7, value: last } }
    await createPreferences({ importAll, storage }).sharePreferences()
    expect(app.file[key]?.value).toBe(last)
    expect(values.get(KEYS[key])).toBe(last)
  },
)

test('a late answer undoes no choice, not even without a storage', async () => {
  for (const isBroken of [false, true]) {
    const { broken, storage } = startStorage([[KEYS.language, 'es']])
    const answers: ((preferences: Preferences) => void)[] = []

    const preferences = createPreferences({
      importAll: () => {
        const { promise, resolve } = Promise.withResolvers<Preferences>()

        answers.push(resolve)

        return promise
      },
      storage,
    })

    if (isBroken) {
      broken.add('storage')
    }

    const starting = preferences.sharePreferences()
    const choosing = preferences.choosePreference('language', 'en')

    answers[1]({ ...NOTHING, language: preferences.readPreference('language') })
    answers[0]({ dismissedVersion: { at: 5, value: '0.3.1' }, language: { at: 5, value: 'es' } })
    await Promise.all([starting, choosing])

    expect(preferences.readPreference('language')?.value).toBe('en')
    expect(preferences.readPreference('dismissedVersion')?.value).toBe('0.3.1')
  }
})

test('what an older Conduit changes is newer than what it replaced', async () => {
  const { app, importAll } = startApp()
  const { storage, values } = startStorage([[KEYS.language, 'es']])

  for (const language of ['es', 'en', 'es']) {
    values.set(KEYS.language, language)
    await createPreferences({ importAll, storage }).sharePreferences()
    expect(app.file.language?.value).toBe(language)
  }
})

test('without a storage the app still has it all, and nothing throws', async () => {
  for (const broken of ['getItem', 'setItem', 'storage'] as const) {
    const { app, importAll } = startApp({ language: { at: 5, value: 'en' } })
    const webview = startStorage([
      [KEYS.language, 'es'],
      [`${KEYS.language}-chosen`, '1 es'],
    ])
    const stored = [...webview.values]

    webview.broken.add(broken)

    const preferences = createPreferences({ importAll, storage: webview.storage })

    await preferences.sharePreferences()
    expect(preferences.readPreference('language')?.value).toBe('en')
    expect([...webview.values]).toEqual(stored)

    await preferences.choosePreference('dismissedVersion', '0.3.1')
    expect(preferences.readPreference('dismissedVersion')?.value).toBe('0.3.1')
    expect(app.file.dismissedVersion?.value).toBe('0.3.1')

    // Its old copy comes back, and it's still old
    webview.broken.clear()
    await createPreferences({ importAll, storage: webview.storage }).sharePreferences()
    expect(app.file.language?.value).toBe('en')
    expect(webview.values.get(KEYS.language)).toBe('en')
    expect(webview.values.get(KEYS.dismissedVersion)).toBe('0.3.1')
  }
})

test('a copy that could not be read is not written over with an older one', async () => {
  // It can be read again after Conduit starts once more, or before the app answers
  for (const isSoon of [false, true]) {
    const { app, importAll } = startApp({ language: { at: 5, value: 'en' } })
    const { broken, storage } = startStorage([
      [KEYS.language, 'es'],
      [`${KEYS.language}-chosen`, '6 es'],
    ])

    broken.add('getItem')

    const sharing = createPreferences({ importAll, storage }).sharePreferences()

    if (isSoon) {
      broken.clear()
    }

    await sharing
    broken.clear()
    await createPreferences({ importAll, storage }).sharePreferences()

    expect(app.file.language?.value).toBe('es')
  }
})

test('a value that could not be stored leaves the old one as old', async () => {
  const { app, importAll } = startApp({ language: { at: 5, value: 'en' } })
  const { storage, values } = startStorage([
    [KEYS.language, 'es'],
    [`${KEYS.language}-chosen`, '1 es'],
  ])

  const withoutValue = () => {
    const { getItem, setItem } = storage()

    return {
      getItem,
      setItem: (key: string, value: string) => {
        if (key === KEYS.language) {
          throw new Error('synthetic: no room')
        }

        setItem(key, value)
      },
    }
  }

  await createPreferences({ importAll, storage: withoutValue }).sharePreferences()
  await createPreferences({ importAll, storage }).sharePreferences()

  expect(app.file.language).toEqual({ at: 5, value: 'en' })
  expect(values.get(KEYS.language)).toBe('en')
})

test('a wrong clock or a damaged time neither stop a choice', async () => {
  const future = Date.now() + 1_000_000_000

  for (const [stored, at] of [
    [`${future} es`, future],
    ['noon es', 0],
    ['-1 es', 0],
    ['1.5 es', 0],
    ['1e99 es', 0],
    ['', 0],
  ] as const) {
    const { app, importAll } = startApp()
    const { storage } = startStorage([
      [KEYS.language, 'es'],
      [`${KEYS.language}-chosen`, stored],
    ])
    const preferences = createPreferences({ importAll, storage })

    await preferences.sharePreferences()
    expect(app.file.language?.value).toBe('es')
    expect(app.file.language?.at).toBeLessThanOrEqual(at + 1)
    await preferences.choosePreference('language', 'en')
    expect(app.file.language?.value).toBe('en')
  }
})
