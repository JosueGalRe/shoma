import { createEffect, createMemo, onCleanup, untrack } from 'solid-js'

import { useToast } from '@shoma/ui/use-toast'

import { createLcuQueryOptions, gameflowPhaseDescriptor, regionLocaleDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useSettingsStore } from '@/core/state/settings-store'
import {
  currentLanguage,
  i18n,
  type LanguageCode,
  matchSupportedLanguage,
  resolveEffectiveLanguage,
  useTranslation,
} from '@/i18n'

const CLIENT_LANGUAGE_TOAST_ID = 'client-language-mismatch'
const CLIENT_LANGUAGE_TOAST_TIMEOUT_MS = 10_000
const CALM_GAMEFLOW_PHASES = new Set(['', 'EndOfGame', 'Lobby', 'None'])

// Keeps Loom's language synchronized with the League client in Automatic mode according to the user's priority.
// Shows a single discreet toast with a persisted "Don't show again" opt-out when the client speaks another language.
export function ClientLanguageSync() {
  const { t } = useTranslation()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const settings = useSettingsStore()

  const regionLocaleQuery = useQuery(() => {
    return createLcuQueryOptions(regionLocaleDescriptor, transport())
  })
  const gameflowPhaseQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowPhaseDescriptor, transport())
  })

  const clientLanguage = createMemo<LanguageCode | null>(() => {
    const regionLocale = readQueryData(regionLocaleQuery)

    if (!regionLocale) {
      return null
    }

    return matchSupportedLanguage(regionLocale.locale) ?? matchSupportedLanguage(regionLocale.webLanguage)
  })

  // Persist the last observed League client language so subsequent cold starts boot directly in that language.
  createEffect(clientLanguage, (client) => {
    if (client === null) {
      return
    }

    const previous = untrack(() => {
      return settings.lastClientLanguage
    })

    if (previous !== client) {
      settings.setLastClientLanguage(client)
    }
  })

  // Apply Automatic language resolution once the League client reports a supported locale.
  createEffect(
    () => {
      return {
        client: clientLanguage(),
        manual: settings.language,
        priority: settings.languagePriority,
      }
    },
    ({ client, manual, priority }) => {
      if (manual !== null || client === null) {
        return
      }

      const effective = resolveEffectiveLanguage({
        clientLanguage: client,
        manualLanguage: null,
        priority,
      })

      if (effective !== untrack(currentLanguage)) {
        void i18n.changeLanguage(effective)
      }
    },
  )

  let promptedClientLanguage: LanguageCode | null = null

  // Offer a one-time discreet toast per session when Loom is using a different language than the League client.
  createEffect(
    () => {
      const active = currentLanguage()
      const client = clientLanguage()

      return {
        active,
        client,
        dontShowLabel: t('settings.clientLanguageMismatch.dontShowAgain'),
        manual: settings.language,
        phase: readQueryData(gameflowPhaseQuery) ?? '',
        priority: settings.languagePriority,
        suppressed: settings.suppressClientLanguagePrompt,
        switchLabel: t('settings.clientLanguageMismatch.switch'),
        title: client
          ? t('settings.clientLanguageMismatch.title', {
              language: t(`settings.languages.${client}`),
            })
          : '',
      }
    },
    ({ active, client, dontShowLabel, manual, phase, priority, suppressed, switchLabel, title }) => {
      if (client === null || client === active || suppressed) {
        toast.close(CLIENT_LANGUAGE_TOAST_ID)

        return
      }

      // Automatic + client-first resolves immediately via the effect above, so never flash a mismatch toast.
      if (manual === null && priority === 'client-first') {
        return
      }

      if (!CALM_GAMEFLOW_PHASES.has(phase) || promptedClientLanguage === client) {
        return
      }

      promptedClientLanguage = client

      toast.add({
        action: {
          label: switchLabel,
          onClick: () => {
            const isAutomatic =
              untrack(() => {
                return settings.language
              }) === null

            if (isAutomatic) {
              settings.setLanguagePriority('client-first')
            } else {
              settings.setLanguage(client)
            }

            void i18n.changeLanguage(client)
          },
        },
        id: CLIENT_LANGUAGE_TOAST_ID,
        secondaryAction: {
          label: dontShowLabel,
          onClick: () => {
            settings.setSuppressClientLanguagePrompt(true)
          },
        },
        timeout: CLIENT_LANGUAGE_TOAST_TIMEOUT_MS,
        title,
        type: 'info',
      })
    },
  )

  onCleanup(() => {
    toast.close(CLIENT_LANGUAGE_TOAST_ID)
  })

  return null
}
