import childProcess from 'node:child_process'
import path from 'node:path'

import { i18nextVitePlugin } from '@i18next-selector/vite-plugin'
import babel from '@rolldown/plugin-babel'
import stylex from '@stylexjs/unplugin/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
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
  return {
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'react',
                test: /node_modules\/(?<pkg>react|react-dom|scheduler)\//,
              },
              {
                name: 'tanstack',
                test: /node_modules\/@tanstack\//,
              },
              {
                name: 'i18n',
                test: /node_modules\/(?<pkg>i18next|react-i18next)\//,
              },
              // Before vendor, which the entry loads: only the scanner needs it
              {
                name: 'qr',
                test: /node_modules\/qr\//,
              },
              {
                name: 'vendor',
                test: /node_modules\//,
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
      // First, so it compiles @shoma/ui and app styles before the router and React plugins see them
      stylex({
        lightningcssOptions: { minify: true },
        unstable_moduleResolution: { rootDir: path.resolve('..'), type: 'commonJS' },
        // Keeps StyleX ahead of styles.css's base reset in dev and build alike
        useCSSLayers: { before: ['reset'] },
      }),
      tanstackRouter({
        autoCodeSplitting: true,
      }),
      react(),
      babel({ presets: [reactCompilerPreset()] }),
      i18nextVitePlugin({
        silent: true,
        sourceDir: path.join(path.resolve('src'), 'i18n', 'generated'),
      }),
      consoleForwardPlugin({
        enabled: mode !== 'production',
        levels: ['log', 'warn', 'error', 'info', 'debug'],
      }),
      VitePWA({
        filename: 'pwa-sw.ts',
        injectRegister: 'auto',
        manifest: false,
        registerType: 'prompt',
        srcDir: 'src',
        strategies: 'injectManifest',
      }),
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
