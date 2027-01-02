import { render } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { TopBar } from '@/components/layout/top-bar'
import { gameflowPhaseDescriptor } from '@/core/lcu/queries'
import { clearLogs, createLogger, formatLogs } from '@/core/logger'
import { PwaUpdateContext } from '@/core/pwa/pwa-update-context'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { initialSettingsStoreState, useSettingsStore } from '@/core/state/settings-store'
import { initialUiStoreState, useUiStore } from '@/core/state/ui-store'
import { ClientLanguageSync } from '@/features/settings/client-language-sync'
import { i18n, resolveEffectiveLanguage } from '@/i18n'
import { SettingsSheet } from '@/screens/lobby/components/settings-sheet'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

import type { PwaUpdateController } from '@/core/pwa/use-pwa-update'

let transport: MockLcuTransport

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return () => {
        return transport
      }
    },
  }
})

async function settle(ms = 30): Promise<void> {
  flush()

  await new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
  flush()
}

function resetSettings() {
  useSettingsStore.setState({ ...initialSettingsStoreState })
  useUiStore.setState({ ...initialUiStoreState })
}

describe('resolveEffectiveLanguage priority order', () => {
  test('respects manual choice first, then priority between client and browser, then English fallback', () => {
    expect(
      resolveEffectiveLanguage({
        browserLanguage: 'es',
        clientLanguage: 'es',
        manualLanguage: 'en',
        priority: 'client-first',
      }),
    ).toBe('en')

    expect(
      resolveEffectiveLanguage({
        browserLanguage: 'en',
        clientLanguage: 'es',
        manualLanguage: null,
        priority: 'client-first',
      }),
    ).toBe('es')

    expect(
      resolveEffectiveLanguage({
        browserLanguage: 'en',
        clientLanguage: 'es',
        manualLanguage: null,
        priority: 'browser-first',
      }),
    ).toBe('en')

    // Unsupported browser falls back to client even in browser-first mode
    expect(
      resolveEffectiveLanguage({
        browserLanguage: null,
        clientLanguage: 'es',
        manualLanguage: null,
        priority: 'browser-first',
      }),
    ).toBe('es')

    expect(
      resolveEffectiveLanguage({
        browserLanguage: null,
        clientLanguage: null,
        manualLanguage: null,
        priority: 'client-first',
      }),
    ).toBe('en')
  })
})

describe('ClientLanguageSync', () => {
  beforeEach(async () => {
    resetSettings()
    await i18n.changeLanguage('en')
    vi.stubGlobal('navigator', { language: 'en-US', languages: ['en-US'] })
  })

  afterEach(async () => {
    resetSettings()
    await i18n.changeLanguage('en')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  test('automatically adopts the League client language in default Automatic (client-first) mode without a toast', async () => {
    transport = createMockLcuTransport({
      [LcuPaths.gameflow.phase]: 'Lobby',
      '/riotclient/region-locale': { locale: 'es_MX', region: 'LA1', webLanguage: 'es', webRegion: 'lan' },
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const root = document.createElement('div')

    document.body.append(root)

    const dispose = render(() => {
      return (
        <QueryClientProvider client={queryClient}>
          <ToastProvider closeLabel="Close">
            <ClientLanguageSync />
          </ToastProvider>
        </QueryClientProvider>
      )
    }, root)

    try {
      await settle(60)
      expect(i18n.resolvedLanguage).toBe('es')
      expect(useSettingsStore.getState().lastClientLanguage).toBe('es')
      expect(document.body.textContent).not.toContain('Tu cliente de LoL')
      expect(document.body.textContent).not.toContain('Your League client')
    } finally {
      dispose()
      root.remove()
      queryClient.clear()
    }
  })

  test('shows a discreet mismatch toast when manual language differs, and persists "Don\'t show again"', async () => {
    useSettingsStore.getState().setLanguage('en')
    transport = createMockLcuTransport({
      [LcuPaths.gameflow.phase]: 'Lobby',
      '/riotclient/region-locale': { locale: 'es_MX', region: 'LA1', webLanguage: 'es', webRegion: 'lan' },
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const root = document.createElement('div')

    document.body.append(root)

    const dispose = render(() => {
      return (
        <QueryClientProvider client={queryClient}>
          <ToastProvider closeLabel="Close">
            <ClientLanguageSync />
          </ToastProvider>
        </QueryClientProvider>
      )
    }, root)

    try {
      await settle(60)
      expect(i18n.resolvedLanguage).toBe('en')
      expect(document.body.textContent).toContain('Your League client is in Spanish')

      const dontShowButton = [...document.body.querySelectorAll('button')].find((button) => {
        return button.textContent?.includes("Don't show again")
      })

      expect(dontShowButton).toBeDefined()
      dontShowButton?.click()
      await settle(40)
      expect(useSettingsStore.getState().suppressClientLanguagePrompt).toBe(true)
    } finally {
      dispose()
      root.remove()
      queryClient.clear()
    }
  })

  test('switches language from the mismatch toast action and hides the toast during ChampSelect', async () => {
    useSettingsStore.getState().setLanguage('en')
    transport = createMockLcuTransport({
      [LcuPaths.gameflow.phase]: 'ChampSelect',
      '/riotclient/region-locale': { locale: 'es_MX', region: 'LA1', webLanguage: 'es', webRegion: 'lan' },
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const root = document.createElement('div')

    document.body.append(root)

    const dispose = render(() => {
      return (
        <QueryClientProvider client={queryClient}>
          <ToastProvider closeLabel="Close">
            <ClientLanguageSync />
          </ToastProvider>
        </QueryClientProvider>
      )
    }, root)

    try {
      await settle(60)
      // Must stay silent during ChampSelect
      expect(document.body.textContent).not.toContain('Your League client is in Spanish')

      // Transition to Lobby -> toast now appears
      queryClient.setQueryData(gameflowPhaseDescriptor.queryKey, 'Lobby')
      await settle(60)
      expect(document.body.textContent).toContain('Your League client is in Spanish')

      const switchButton = [...document.body.querySelectorAll('button')].find((button) => {
        return button.textContent?.trim() === 'Switch'
      })

      expect(switchButton).toBeDefined()
      switchButton?.click()
      await settle(60)
      expect(i18n.resolvedLanguage).toBe('es')
      expect(useSettingsStore.getState().language).toBe('es')
    } finally {
      dispose()
      root.remove()
      queryClient.clear()
    }
  })

  test('SettingsSheet exposes Automatic mode with priority options and fixed language overrides', async () => {
    transport = createMockLcuTransport({
      '/riotclient/region-locale': { locale: 'es_MX', region: 'LA1', webLanguage: 'es', webRegion: 'lan' },
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const root = document.createElement('div')

    document.body.append(root)

    const dispose = render(() => {
      return (
        <QueryClientProvider client={queryClient}>
          <SettingsSheet open onOpenChange={() => {}} />
        </QueryClientProvider>
      )
    }, root)

    try {
      await settle(60)
      expect(document.body.textContent).toContain('Automatic (English)')
      expect(document.body.textContent).toContain('League client first')
      expect(document.body.textContent).toContain('Browser first')

      const browserFirstRadio = [...document.body.querySelectorAll('input[type="radio"]')].find((input) => {
        return input.getAttribute('value') === 'browser-first'
      })

      expect(browserFirstRadio).toBeDefined()
      browserFirstRadio?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await settle(40)
      expect(useSettingsStore.getState().languagePriority).toBe('browser-first')
    } finally {
      dispose()
      root.remove()
      queryClient.clear()
    }
  })

  test('SettingsSheet displays the current build and handles manual update checks and install actions', async () => {
    transport = createMockLcuTransport({
      '/riotclient/region-locale': { locale: 'en_US', region: 'NA1', webLanguage: 'en', webRegion: 'na' },
    })

    const [available, setAvailable] = createSignal(false)
    const [checking, setChecking] = createSignal(false)
    const [updating] = createSignal(false)
    const [failed] = createSignal(false)
    const [loadError] = createSignal(false)
    const update = vi.fn()
    const checkForUpdates = vi.fn(async () => {
      setChecking(true)
      await Promise.resolve()
      setChecking(false)

      return available() ? ('available' as const) : ('up-to-date' as const)
    })

    const pwa: PwaUpdateController = {
      available,
      checkForUpdates,
      checking,
      dismiss: vi.fn(),
      failed,
      isPreloadError: () => {
        return false
      },
      loadError,
      needsRefresh: available,
      preloadFailed: vi.fn(),
      update,
      updating,
    }

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const root = document.createElement('div')

    document.body.append(root)

    const dispose = render(() => {
      return (
        <QueryClientProvider client={queryClient}>
          <PwaUpdateContext value={pwa}>
            <SettingsSheet open onOpenChange={() => {}} />
          </PwaUpdateContext>
        </QueryClientProvider>
      )
    }, root)

    try {
      await settle(60)
      expect(document.body.textContent).toContain('App version')
      expect(document.body.textContent).toContain(`Build ${__GIT_COMMIT_SHORT__}`)

      const checkButton = [...document.body.querySelectorAll('button')].find((button) => {
        return button.textContent?.trim() === 'Check for updates'
      })

      expect(checkButton).toBeDefined()
      checkButton?.click()
      await settle(40)
      expect(checkForUpdates).toHaveBeenCalledTimes(1)
      expect(document.body.textContent).toContain("You're on the latest version.")

      setAvailable(true)
      await settle(40)

      const updateNowButton = [...document.body.querySelectorAll('button')].find((button) => {
        return button.textContent?.includes('Update Now')
      })

      expect(updateNowButton).toBeDefined()
      updateNowButton?.click()
      await settle(20)
      expect(update).toHaveBeenCalledWith(true)
    } finally {
      dispose()
      root.remove()
      queryClient.clear()
    }
  })

  test('SettingsSheet stays open and lets users copy local logs only in debug mode', async () => {
    const writeText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined)

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })

    transport = createMockLcuTransport({
      '/riotclient/region-locale': { locale: 'en_US', region: 'NA1', webLanguage: 'en', webRegion: 'na' },
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const root = document.createElement('div')

    document.body.append(root)

    const dispose = render(() => {
      const ui = useUiStore()

      return (
        <QueryClientProvider client={queryClient}>
          <RelayClientContext
            value={{
              client: () => {
                return null
              },
              state: () => {
                return RelayClientState.CONNECTED
              },
              transport: () => {
                return transport
              },
            }}
          >
            <TopBar title={<span>Draft Pick</span>} onBack={() => {}} />

            <SettingsSheet open={ui.isSettingsOpen} onOpenChange={ui.setSettingsOpen} />
          </RelayClientContext>
        </QueryClientProvider>
      )
    }, root)

    try {
      await settle(40)
      expect(useUiStore.getState().isSettingsOpen).toBe(false)

      const settingsButton = root.querySelector('button[aria-label="Open settings"]')

      expect(settingsButton).not.toBeNull()
      settingsButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await settle(60)
      expect(useUiStore.getState().isSettingsOpen).toBe(true)
      expect(document.body.textContent).toContain('App version')

      const debug = document.querySelector<HTMLInputElement>('input[role="switch"][aria-label="Debug mode"]')
      const diagnostics = document.querySelector('[aria-labelledby="settings-diagnostics-heading"]')

      expect(debug?.checked).toBe(false)
      expect(diagnostics?.textContent).not.toContain('Copy logs')
      debug?.click()
      flush()
      expect(debug?.checked).toBe(true)
      expect(localStorage.getItem('shoma-debug')).toBe('true')
      expect(useUiStore.getState().isSettingsOpen).toBe(true)

      const copy = diagnostics?.querySelector('button')
      const status = () => {
        return diagnostics?.querySelector('[role="status"]')?.textContent
      }

      expect(copy?.textContent).toContain('Copy logs')
      expect(status()).toBeUndefined()
      clearLogs()
      copy?.click()
      flush()
      expect(status()).toBe('No logs yet.')
      expect(writeText).not.toHaveBeenCalled()

      vi.spyOn(console, 'info').mockImplementation(() => {})
      createLogger('relay').info('connected')
      const logs = formatLogs()

      expect(logs).not.toBe('')
      copy?.click()
      await settle(0)
      expect(writeText).toHaveBeenCalledWith(logs)
      expect(status()).toBe('Logs copied.')

      writeText.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      copy?.click()
      await settle(0)
      expect(status()).toBe('Could not copy logs.')

      debug?.click()
      flush()
      expect(debug?.checked).toBe(false)
      expect(diagnostics?.textContent).not.toContain('Copy logs')
      expect(localStorage.getItem('shoma-debug')).toBe('false')
    } finally {
      clearLogs()
      localStorage.removeItem('shoma-debug')
      dispose()
      root.remove()
      queryClient.clear()
    }
  })
})
