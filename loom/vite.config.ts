import childProcess from 'node:child_process'
import path from 'node:path'

import solid from '@solidjs/vite-plugin'
import stylex from '@stylexjs/unplugin/vite'
import { consoleForwardPlugin } from 'vite-console-forward-plugin'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite-plus'

const srcDir = path.resolve('src')

function getGitCommitShort(): string {
  try {
    return childProcess.execSync('git rev-parse --short HEAD', { cwd: path.resolve('..'), encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function getGitCommitFull(): string {
  try {
    return childProcess.execSync('git rev-parse HEAD', { cwd: path.resolve('..'), encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function getGitCommitUrl(): string {
  const fullCommit = getGitCommitFull()

  if (fullCommit === 'unknown') {
    return '#'
  }

  return `https://github.com/JosueGalRe/shoma/commit/${fullCommit}`
}

export default defineConfig(({ mode }) => {
  const isTest = mode === 'test'

  return {
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'solid',
                test: /node_modules\/(?<pkg>solid-js|@solidjs)\//,
              },
              {
                name: 'tanstack',
                test: /node_modules\/@tanstack\//,
              },
              {
                name: 'i18n',
                test: /node_modules\/i18next\//,
              },
              {
                name: 'qr',
                test: /node_modules\/qr\//,
              },
            ],
          },
        },
      },
    },
    define: {
      __GIT_COMMIT_SHORT__: JSON.stringify(getGitCommitShort()),
      __GIT_COMMIT_URL__: JSON.stringify(getGitCommitUrl()),
    },
    plugins: [
      // First, so it compiles @shoma/ui and app styles before Solid compiles JSX
      stylex({
        lightningcssOptions: { minify: true },
        unstable_moduleResolution: { rootDir: path.resolve('..'), type: 'commonJS' },
        // Keeps StyleX ahead of styles.css's base reset in dev and build alike
        useCSSLayers: { before: ['reset'] },
      }),
      solid(),
      ...(isTest
        ? []
        : [
            consoleForwardPlugin({
              enabled: mode !== 'production',
              levels: ['log', 'warn', 'error', 'info', 'debug'],
            }),
            VitePWA({
              filename: 'pwa-sw.ts',
              injectManifest: {
                globIgnores: ['og-image.*', 'regalia/**'],
                globPatterns: ['**/*.{js,css,html,woff2,svg,png,webmanifest,webp,mp3}'],
                rollupFormat: 'iife',
              },
              injectRegister: null,
              manifest: false,
              srcDir: 'src',
              strategies: 'injectManifest',
            }),
          ]),
    ],
    resolve: {
      alias: {
        '@': srcDir,
        '~': srcDir,
      },
      tsconfigPaths: true,
    },
    server: {
      allowedHosts: true,
      host: '0.0.0.0',
    },
  }
})
