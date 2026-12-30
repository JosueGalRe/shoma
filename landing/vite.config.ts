import path from 'node:path'

import solid from '@solidjs/vite-plugin'
import stylex from '@stylexjs/unplugin/vite'
import { defineConfig } from 'vite-plus'

export default defineConfig({
  plugins: [
    stylex({
      lightningcssOptions: { minify: true },
      unstable_moduleResolution: { rootDir: path.resolve('..'), type: 'commonJS' },
      useCSSLayers: { before: ['reset'] },
    }),
    solid(),
  ],
  resolve: { tsconfigPaths: true },
  server: { allowedHosts: true, host: '0.0.0.0', port: 5177 },
})
