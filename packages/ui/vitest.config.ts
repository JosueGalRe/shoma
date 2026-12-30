import { defineConfig, mergeConfig } from 'vitest/config'

import viteConfig from './vite.config'

export default defineConfig(
  mergeConfig(viteConfig, {
    test: {
      environment: 'jsdom',
      include: ['tests/**/*-test.{ts,tsx}', 'src/**/*-test.{ts,tsx}'],
    },
  }),
)
