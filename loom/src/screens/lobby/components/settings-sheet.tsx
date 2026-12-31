import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { Collapsible } from '@kobalte/core/collapsible'
import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Checkbox } from '@shoma/ui/checkbox'
import { Icon } from '@shoma/ui/icon'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { createLcuQueryOptions, regionLocaleDescriptor } from '@/core/lcu/queries'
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

import type { SettingsSheetProps } from './lobby-screen-types'

// Figma "Settings" (458:39801): a full-height sheet from the dashboard's gear, with the app's language under a section
// That folds as the lobby's invite folders do. Automatic follows the configured priority (League client or browser),
// While picking a specific language keeps it over automatic detection.
export function SettingsSheet(props: SettingsSheetProps) {
  const { i18n, t } = useTranslation()
  const settings = useSettingsStore()
  const transport = useSharedLCUTransport()
  const [isLanguageOpen, setIsLanguageOpen] = createSignal(true)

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

  function applyAutomaticLanguage(priority: LanguagePriority): void {
    const effective = resolveEffectiveLanguage({
      clientLanguage: clientLanguage() ?? settings.lastClientLanguage,
      manualLanguage: null,
      priority,
    })

    void i18n.changeLanguage(effective)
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
                <p {...attrs(text.body4Medium, styles.priorityLabel)}>{t('settings.languagePriority.title')}</p>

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
  priorityLabel: {
    color: color.textSecondary,
    margin: 0,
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
})
