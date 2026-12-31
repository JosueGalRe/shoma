/* eslint-disable import/no-nodejs-modules -- This build step runs in Node only. */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
/* eslint-enable import/no-nodejs-modules */

import { build } from 'vite-plus'

import cloudflareConfig from '../cloudflare.config.ts'

const landingRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputRoot = path.join(landingRoot, '.cloudflare', 'output', 'v1')
const workerRoot = path.join(outputRoot, 'workers', 'default')
const bundleDir = path.join(workerRoot, 'bundle')
const assetsDir = path.join(workerRoot, 'assets')
const clientDistDir = path.join(landingRoot, 'dist', 'client')

await rm(path.join(landingRoot, '.cloudflare', 'output'), { force: true, recursive: true })
await mkdir(bundleDir, { recursive: true })

await build({
  build: {
    emptyOutDir: true,
    lib: {
      entry: path.join(landingRoot, 'src', 'download-worker.ts'),
      fileName: () => {
        return 'index.js'
      },
      formats: ['es'],
    },
    minify: true,
    outDir: bundleDir,
    target: 'es2022',
  },
  configFile: false,
  logLevel: 'warn',
})

await cp(clientDistDir, assetsDir, { dereference: true, recursive: true })

await writeFile(
  path.join(outputRoot, 'config.json'),
  JSON.stringify({
    buildContext: { isPreview: false },
    producer: { name: 'shoma-landing', version: '0.1.0' },
  }),
)

await writeFile(
  path.join(workerRoot, 'worker.config.json'),
  JSON.stringify({
    ...cloudflareConfig.worker,
    manifest: {
      mainModule: 'index.js',
      modules: {
        'index.js': { type: 'esm' },
      },
      type: 'complete',
    },
  }),
)
