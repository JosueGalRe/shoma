import path from 'node:path'

import solid from '@solidjs/vite-plugin'
import stylex from '@stylexjs/unplugin/vite'
import { defineConfig } from 'vite-plus'

export default defineConfig({
  plugins: [
    stylex({
      lightningcssOptions: { minify: true },
      unstable_moduleResolution: { rootDir: path.resolve('../..'), type: 'commonJS' },
    }),
    solid(),
  ],
})
