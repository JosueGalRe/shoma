import { defineConfig, mergeConfig } from 'vitest/config'

import viteConfig from './vite.config'

export default defineConfig(
  mergeConfig(viteConfig, {
    test: {
      environment: 'jsdom',
      include: ['**/*.test.{ts,tsx}', '**/*-test.{ts,tsx}'],
      // Kobalte's primitives need the same browser build of Solid as the page.
      server: { deps: { inline: [/@solid-primitives\//] } },
    },
  }),
)
