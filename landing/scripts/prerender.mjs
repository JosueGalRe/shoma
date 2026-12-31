/* eslint-disable import/no-nodejs-modules -- This build step runs in Node only. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
/* eslint-enable import/no-nodejs-modules */

import { handleRequest } from '../dist/server/server.js'
import { DEFAULT_LOCALE, LOCALE_METADATA, PRERENDER_ROUTES } from '../src/i18n/locale-config.ts'

const origin = 'https://shoma.lol'

function buildSitemapXml() {
  const defaultHref = origin + LOCALE_METADATA[DEFAULT_LOCALE].path
  const urls = PRERENDER_ROUTES.map((route) => {
    const alternates = [
      ...PRERENDER_ROUTES.map((alt) => {
        return `    <xhtml:link rel="alternate" hreflang="${alt.hreflang}" href="${origin}${alt.path}" />`
      }),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${defaultHref}" />`,
    ].join('\n')

    return `  <url>\n    <loc>${origin}${route.path}</loc>\n${alternates}\n  </url>`
  }).join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`
}

for (const route of PRERENDER_ROUTES) {
  const response = await handleRequest(new Request(`${origin}${route.path}`))
  const html = await response.text()

  assert.equal(response.status, 200, route.path)
  assert.match(html, new RegExp(`<html\\b[^>]* lang="${route.hreflang}"`), route.path)
  assert.match(html, /<main\b[^>]*>[\s\S]*?<h1\b[^>]*>\s*[^<\s][\s\S]*?<\/main>/, route.path)
  assert.match(html, /<link rel="stylesheet" href="\/assets\/[^"]+\.css"/, route.path)

  const directory = new URL(`../dist/client${route.path}`, import.meta.url)

  await mkdir(directory, { recursive: true })
  await writeFile(new URL('index.html', directory), html)
}

await writeFile(new URL('../dist/client/sitemap.xml', import.meta.url), buildSitemapXml())
