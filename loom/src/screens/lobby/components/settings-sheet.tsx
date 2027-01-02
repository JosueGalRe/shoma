import { For, Show } from '@solidjs/web'
import { createEffect, createMemo, createSignal } from 'solid-js'

import { Collapsible } from '@kobalte/core/collapsible'
import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { Checkbox } from '@shoma/ui/checkbox'
import { Icon } from '@shoma/ui/icon'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { Switch } from '@shoma/ui/switch'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { useDebugMode } from '@/core/debug'
import { createLcuQueryOptions, regionLocaleDescriptor } from '@/core/lcu/queries'
import { usePwaUpdateContext } from '@/core/pwa/pwa-update-context'
import { type UpdateCheckOutcome } from '@/core/pwa/use-pwa-update'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useSettingsStore } from '@/core/state/settings-store'
import {
  currentLanguage,
  type LanguagePriority,
  matchSupportedLanguage,
  resolveEffectiveLanguage,
  SETTINGS_LANGUAGES,
  useTranslation,
} from '@/i18n'

import { CopyLogsButton } from './copy-logs-button'

import type { SettingsSheetProps } from './lobby-screen-types'

// Figma "Settings" (458:39801): a full-height sheet from the dashboard's gear, with the app's language under a section
// That folds as the lobby's invite folders do. Automatic follows the configured priority (League client or browser),
// While picking a specific language keeps it over automatic detection.
export function SettingsSheet(props: SettingsSheetProps) {
  const { i18n, t } = useTranslation()
  const settings = useSettingsStore()
  const transport = useSharedLCUTransport()
  const pwa = usePwaUpdateContext()
  const [debugMode, setDebugMode] = useDebugMode()
  const [isLanguageOpen, setIsLanguageOpen] = createSignal(true)
  const [checkOutcome, setCheckOutcome] = createSignal<UpdateCheckOutcome | null>(null)

  const regionLocaleQuery = useQuery(() => {
    return createLcuQueryOptions(regionLocaleDescriptor, transport())
  })

  const clientLanguage = createMemo(() => {
    const regionLocale = readQueryData(regionLocaleQuery)

    if (!regionLocale) {
      return null
    }

    return matchSupportedLanguage(regionLocale.locale) ?? matchSupportedLanguage(regionLocale.webLanguage)
  })

  createEffect(
    () => {
      return props.open
    },
    (open) => {
      if (!open) {
        setCheckOutcome(null)
      }
    },
  )

  function applyAutomaticLanguage(priority: LanguagePriority): void {
    const effective = resolveEffectiveLanguage({
      clientLanguage: clientLanguage() ?? settings.lastClientLanguage,
      manualLanguage: null,
      priority,
    })

    void i18n.changeLanguage(effective)
  }

  async function handleCheckForUpdates(): Promise<void> {
    if (!pwa) {
      setCheckOutcome('unavailable')

      return
    }

    setCheckOutcome(null)

    const outcome = await pwa.checkForUpdates()

    setCheckOutcome(outcome)
  }

  const hasPendingUpdate = () => {
    return pwa?.available() === true
  }

  const isUpdateBusy = () => {
    return pwa?.checking() === true || pwa?.updating() === true
  }

  const updateActionLabel = () => {
    if (pwa?.updating()) {
      return t('update.updating')
    }

    if (hasPendingUpdate()) {
      return t('update.updateNow')
    }

    if (pwa?.checking()) {
      return t('settings.updates.checking')
    }

    return t('settings.updates.check')
  }

  const updateStatusMessage = () => {
    if (pwa?.failed()) {
      return t('update.failed')
    }

    const outcome = checkOutcome()

    if (outcome === 'available' || hasPendingUpdate()) {
      return t('settings.updates.available')
    }

    if (outcome === 'up-to-date') {
      return t('settings.updates.upToDate')
    }

    if (outcome === 'error') {
      return t('settings.updates.error')
    }

    if (outcome === 'unavailable') {
      return t('settings.updates.unavailable')
    }

    return null
  }

  return (
    <BottomSheet
      fullHeight
      closeIcon="close"
      closeLabel={t('common.close')}
      open={props.open}
      title={t('settings.title')}
      onOpenChange={props.onOpenChange}
    >
      <div {...attrs(styles.content)}>
        <Collapsible open={isLanguageOpen()} onOpenChange={setIsLanguageOpen} {...attrs(styles.section)}>
          <Collapsible.Trigger {...attrs(text.heading3Medium, styles.trigger)}>
            {t('settings.language')}

            <Icon name="arrow-down" size={20} style={[styles.chevron, !isLanguageOpen() && styles.chevronClosed]} />
          </Collapsible.Trigger>

          <Collapsible.Content {...attrs(styles.panel)}>
            <div {...attrs(styles.options)}>
              <Checkbox
                checked={settings.language === null}
                label={t('settings.automaticLanguage', {
                  language: t(`settings.languages.${currentLanguage()}`),
                })}
                style={[text.heading3Medium, styles.option]}
                onCheckedChange={(checked) => {
                  if (checked) {
                    settings.setLanguage(null)
                    applyAutomaticLanguage(settings.languagePriority)
                  }
                }}
              />

              <Show when={settings.language === null}>
                <div {...attrs(styles.priorityBox)}>
                  <p {...attrs(text.body4Medium, styles.description)}>{t('settings.languagePriority.title')}</p>

                  <RadioGroup
                    aria-label={t('settings.languagePriority.title')}
                    style={styles.priorityChoices}
                    value={settings.languagePriority}
                    onValueChange={(value) => {
                      if (value === 'client-first' || value === 'browser-first') {
                        settings.setLanguagePriority(value)
                        applyAutomaticLanguage(value)
                      }
                    }}
                  >
                    <Radio label={t('settings.languagePriority.clientFirst')} value="client-first" />

                    <Radio label={t('settings.languagePriority.browserFirst')} value="browser-first" />
                  </RadioGroup>
                </div>
              </Show>

              <For each={SETTINGS_LANGUAGES}>
                {(language) => {
                  return (
                    <Checkbox
                      checked={settings.language === language}
                      label={t(`settings.languages.${language}`)}
                      style={[text.heading3Medium, styles.option]}
                      onCheckedChange={(checked) => {
                        // The current one stays checked: there's always an active language mode
                        if (checked) {
                          settings.setLanguage(language)
                          void i18n.changeLanguage(language)
                        }
                      }}
                    />
                  )
                }}
              </For>
            </div>
          </Collapsible.Content>
        </Collapsible>

        <div {...attrs(styles.divider)} />

        <section aria-labelledby="settings-updates-heading" {...attrs(styles.group)}>
          <h3 id="settings-updates-heading" {...attrs(text.heading3Medium, styles.heading)}>
            {t('settings.updates.title')}
          </h3>

          <div {...attrs(styles.row)}>
            <span {...attrs(text.body3, styles.versionLabel)}>{t('settings.updates.currentVersion')}</span>

            <Show
              when={__GIT_COMMIT_URL__ !== '#'}
              fallback={
                <span {...attrs(text.body3Medium, styles.versionValue)}>
                  {t('settings.updates.build', { commit: __GIT_COMMIT_SHORT__ })}
                </span>
              }
            >
              <a
                href={__GIT_COMMIT_URL__}
                rel="noopener noreferrer"
                target="_blank"
                {...attrs(text.body3Medium, styles.versionLink)}
              >
                {t('settings.updates.build', { commit: __GIT_COMMIT_SHORT__ })}
              </a>
            </Show>
          </div>

          <Button
            aria-busy={isUpdateBusy()}
            disabled={isUpdateBusy()}
            style={styles.updateButton}
            variant={hasPendingUpdate() ? 'primary' : 'secondary'}
            onClick={() => {
              if (hasPendingUpdate()) {
                pwa?.update(true)

                return
              }

              void handleCheckForUpdates()
            }}
          >
            {updateActionLabel()}
          </Button>

          <Show when={updateStatusMessage()}>
            {(message) => {
              return (
                <p role="status" {...attrs(text.body4, styles.description)}>
                  {message()}
                </p>
              )
            }}
          </Show>
        </section>

        <div {...attrs(styles.divider)} />

        <section aria-labelledby="settings-diagnostics-heading" {...attrs(styles.group)}>
          <h3 id="settings-diagnostics-heading" {...attrs(text.heading3Medium, styles.heading)}>
            {t('settings.diagnostics.title')}
          </h3>

          <div {...attrs(styles.row)}>
            <span {...attrs(text.body3Medium)}>{t('settings.diagnostics.debugMode')}</span>

            <Switch aria-label={t('settings.diagnostics.debugMode')} checked={debugMode()} onCheckedChange={setDebugMode} />
          </div>

          <p {...attrs(text.body4, styles.description)}>{t('settings.diagnostics.description')}</p>

          <Show when={debugMode()}>
            <CopyLogsButton />
          </Show>
        </section>
      </div>
    </BottomSheet>
  )
}

const slideDown = keyframes({
  from: { height: 0 },
  to: { height: 'var(--kb-collapsible-content-height)' },
})

const slideUp = keyframes({
  from: { height: 'var(--kb-collapsible-content-height)' },
  to: { height: 0 },
})

const styles = create({
  chevron: {
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'transform',
  },
  chevronClosed: {
    transform: 'rotate(-90deg)',
  },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
  },
  description: {
    color: color.textSecondary,
    margin: 0,
  },
  divider: {
    backgroundColor: color.border,
    height: 1,
    width: '100%',
  },
  group: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  heading: {
    color: color.text,
    margin: 0,
  },
  // Figma: Heading 3 labels 16px from the box
  option: {
    gap: 16,
  },
  // Figma: 16 under the name and between the rows
  options: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingBlockStart: 16,
  },
  panel: {
    animationDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    animationName: { ':is([data-closed])': slideUp, ':is([data-expanded])': slideDown, default: 'none' },
    animationTimingFunction: 'ease-out',
    overflow: 'hidden',
  },
  priorityBox: {
    borderInlineStartColor: color.border,
    borderInlineStartStyle: 'solid',
    borderInlineStartWidth: 2,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    marginInlineStart: 10,
    paddingInlineStart: 16,
  },
  priorityChoices: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  row: {
    alignItems: 'center',
    display: 'flex',
    gap: 12,
    justifyContent: 'space-between',
  },
  // The sheet's body pads 10, the Figma 16
  section: {
    display: 'flex',
    flexDirection: 'column',
    paddingBlockStart: 6,
  },
  trigger: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'transparent',
    borderWidth: 0,
    color: color.text,
    cursor: 'pointer',
    display: 'flex',
    gap: 10,
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 0,
  },
  updateButton: {
    width: '100%',
  },
  versionLabel: {
    color: color.textSecondary,
  },
  versionLink: {
    color: color.brand,
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    textDecoration: { ':hover': 'underline', default: 'none' },
  },
  versionValue: {
    color: color.text,
  },
})
