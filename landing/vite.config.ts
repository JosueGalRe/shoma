import path from 'node:path'

import solid from '@solidjs/vite-plugin'
import stylex from '@stylexjs/unplugin/vite'
import { defineConfig } from 'vite-plus'

export const landingConfig = defineConfig({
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
