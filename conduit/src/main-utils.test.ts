import { type ComponentType, createElement } from 'react'

import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import App from './app'
import { chooseRoot } from './main-utils'
import NativeSettings from './native-settings'

const choose = (checkNative: Promise<boolean>) => {
  return chooseRoot(
    () => {
      return checkNative
    },
    { native: NativeSettings, webview: App },
  )
}

const markup = (root: ComponentType) => {
  const storage = {
    getItem: () => {
      return 'es'
    },
  }

  Object.assign(globalThis, { localStorage: storage })

  return renderToStaticMarkup(createElement(root))
}

test('with the native window the webview mounts neither the code nor its QR', async () => {
  const root = await choose(Promise.resolve(true))

  expect(root).toBe(NativeSettings)
  expect(markup(root)).toBe('')
})

test('the webview mounts its window without it, or without an answer', async () => {
  const root = await choose(Promise.resolve(false))

  expect(root).toBe(App)
  expect(markup(root)).toContain('Conduit')
  expect(await choose(Promise.reject(new Error('synthetic')))).toBe(App)
})
