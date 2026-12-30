import { type Accessor, createMemo, createSignal, onSettled } from 'solid-js'

import { isBeforeInstallPromptEvent } from './use-install-prompt-utils'

import type { BeforeInstallPromptEvent } from './use-install-prompt-types'

export interface UseInstallPromptResult {
  canInstall: Accessor<boolean>
  promptInstall: () => Promise<boolean>
}

export function useInstallPrompt(): UseInstallPromptResult {
  const [installPrompt, setInstallPrompt] = createSignal<BeforeInstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = createSignal(false)

  const handleBeforeInstallPrompt = (event: Event) => {
    event.preventDefault()

    if (isBeforeInstallPromptEvent(event)) {
      setInstallPrompt(event)
    }
  }

  const handleAppInstalled = () => {
    setIsInstalled(true)
    setInstallPrompt(null)
  }

  onSettled(() => {
    if (typeof globalThis.addEventListener !== 'function') {
      return undefined
    }

    globalThis.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    globalThis.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      globalThis.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      globalThis.removeEventListener('appinstalled', handleAppInstalled)
    }
  })

  const canInstall = createMemo(() => {
    return Boolean(installPrompt()) && !isInstalled()
  })

  const promptInstall = async (): Promise<boolean> => {
    const promptEvent = installPrompt()

    if (!promptEvent) {
      return false
    }

    await promptEvent.prompt()

    const choice = await promptEvent.userChoice
    const accepted = choice.outcome === 'accepted'

    if (accepted) {
      setIsInstalled(true)
    }

    setInstallPrompt(null)

    return accepted
  }

  return {
    canInstall,
    promptInstall,
  }
}
