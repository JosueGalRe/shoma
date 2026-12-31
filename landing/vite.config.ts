import { readFileSync } from 'node:fs'
import path from 'node:path'

import solid from '@solidjs/vite-plugin'
import stylex from '@stylexjs/unplugin/vite'
import { defineConfig } from 'vite-plus'

function readConduitVersion(): string {
  const cargoTomlPath = path.resolve(import.meta.dirname, '../conduit/Cargo.toml')
  const cargoToml = readFileSync(cargoTomlPath, 'utf8')
  const match = /^version\s*=\s*"(?<version>[^"]+)"/m.exec(cargoToml)
  const version = match?.groups?.version

  if (!version) {
    throw new Error(`Unable to read Conduit version from ${cargoTomlPath}`)
  }

  return `v${version}`
}

export const landingConfig = defineConfig({
  define: {
    __CONDUIT_VERSION__: JSON.stringify(readConduitVersion()),
  },
  plugins: [
    stylex({
      lightningcssOptions: { minify: true },
      unstable_moduleResolution: { rootDir: path.resolve('..'), type: 'commonJS' },
      useCSSLayers: { before: ['reset'] },
    }),
    solid({
      ssr: true,
      start: { app: 'src/landing-page.tsx', document: 'src/document.tsx', renderMode: 'async' },
    }),
  ],
  resolve: { tsconfigPaths: true },
  server: { allowedHosts: true, host: '0.0.0.0', port: 5177 },
})

export default defineConfig(({ isPreview }) => {
  if (isPreview) {
    return {
      appType: 'mpa',
      build: { outDir: 'dist/client' },
      plugins: [
        {
          configurePreviewServer(server) {
            server.middlewares.use((request, response, next) => {
              const url = new URL(request.url ?? '/', 'http://localhost')

              if (url.pathname === '/es') {
                response.writeHead(308, { Location: `/es/${url.search}` }).end()
              } else {
                next()
              }
            })
          },
          name: 'static-trailing-slash',
        },
      ],
    }
  }

  return landingConfig
})
