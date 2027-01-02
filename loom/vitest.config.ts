import { configDefaults, defineConfig, mergeConfig } from 'vitest/config'

import viteConfig from './vite.config'

import type { ConfigEnv, UserConfig } from 'vite'

// `.ts` test files that rely on jsdom browser globals (DOM, window, localStorage, history, Notification, etc.).
// Pure `.ts` tests run in the `node` project below to avoid unnecessary jsdom instantiation.
const domTsTests = [
  'src/core/debug-test.ts',
  'src/core/logger-test.ts',
  'src/core/navigation/navigation-store-test.ts',
  'src/core/pwa/use-pwa-update-test.ts',
  'src/core/query-test.ts',
  'src/core/state/persisted-store-behavior-test.ts',
  'src/core/state/session-store-test.ts',
  'src/features/champ-select/champ-select-filters-store-test.ts',
  'src/features/connect/hooks/use-connection-flow-test.ts',
  'src/features/connect/recent-sessions-store-test.ts',
  'src/features/connect/scan/scan-qr-test.ts',
  'src/features/lobby/hooks/use-lobby-support-test.ts',
  'src/features/notifications/notification-utils-test.ts',
  'src/hooks/use-countdown-test.ts',
  'src/lib/reconnect-utils-test.ts',
  'src/sim/sim-relay-test.ts',
  'tests/integration/i18n-language-and-connected-copy-test.ts',
  'tests/integration/lcu-diagnostics-test.ts',
  'tests/integration/notification-recovery-test.ts',
  'tests/integration/pwa-sw-test.ts',
  'tests/unit/ddragon-client-test.ts',
  'tests/unit/i18n-parity-test.ts',
  'tests/unit/notifications-test.ts',
  'tests/unit/persist-hydration-test.ts',
  'tests/unit/relay-store-test.ts',
  'tests/unit/social-preview-test.ts',
]

// Disable Node 25+'s experimental WebStorage getter in the `node` project (avoids `--localstorage-file` warnings).
const nodeExecArgv = process.allowedNodeEnvironmentFlags.has('--no-experimental-webstorage')
  ? ['--no-experimental-webstorage']
  : []

function resolveViteConfig(configEnv: ConfigEnv): UserConfig {
  if (typeof viteConfig === 'function') {
    const resolved = viteConfig(configEnv)

    return resolved
  }

  return viteConfig
}

export default defineConfig((configEnv) => {
  return mergeConfig(resolveViteConfig(configEnv), {
    ssr: {
      // Inline Solid packages under browser conditions so `node` loads Solid's client reactive runtime (`solid.dev.js`).
      noExternal: [/^solid-js(?:\/|$)/, /^@solidjs\//, /^@tanstack\/solid-query(?:\/|$)/],
      resolve: {
        conditions: ['development', 'browser'],
      },
    },
    test: {
      pool: 'threads',
      projects: [
        {
          extends: true,
          test: {
            environment: 'node',
            exclude: [...configDefaults.exclude, ...domTsTests],
            execArgv: nodeExecArgv,
            include: ['**/*.test.ts', '**/*-test.ts'],
            name: 'node',
            pool: 'vmThreads',
          },
        },
        {
          extends: true,
          test: {
            // Keep `jsdom` on `threads` rather than `vmThreads`: jsdom's VM realm omits `crypto.subtle`.
            // It also makes `window` non-configurable and runs `history` timers on the outer realm.
            environment: 'jsdom',
            include: ['**/*.test.tsx', '**/*-test.tsx', ...domTsTests],
            name: 'jsdom',
            setupFiles: ['./vitest.setup.ts'],
          },
        },
      ],
    },
  })
})
