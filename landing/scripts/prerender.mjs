/* eslint-disable import/no-nodejs-modules -- This build step runs in Node only. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
/* eslint-enable import/no-nodejs-modules */

import { handleRequest } from '../dist/server/server.js'

for (const [path, locale] of [
  ['/', 'en'],
  ['/es/', 'es'],
]) {
  const response = await handleRequest(new Request(`https://shoma.lol${path}`))
  const html = await response.text()

  assert.equal(response.status, 200, path)
  assert.match(html, new RegExp(`<html\\b[^>]* lang="${locale}"`), path)
  assert.match(html, /<main\b[^>]*>[\s\S]*?<h1\b[^>]*>\s*[^<\s][\s\S]*?<\/main>/, path)
  assert.match(html, /<link rel="stylesheet" href="\/assets\/[^"]+\.css"/, path)

  const directory = new URL(`../dist/client${path}`, import.meta.url)

  await mkdir(directory, { recursive: true })
  await writeFile(new URL('index.html', directory), html)
}
