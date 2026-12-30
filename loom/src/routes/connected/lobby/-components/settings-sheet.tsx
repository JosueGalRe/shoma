import { For } from '@solidjs/web'
import { createSignal, onSettled } from 'solid-js'

import { Collapsible } from '@kobalte/core/collapsible'
import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Checkbox } from '@shoma/ui/checkbox'
import { Icon } from '@shoma/ui/icon'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { useSettingsStore } from '@/core/state/settings-store'
import { useTranslation } from '@/i18n'

import type { SettingsSheetProps } from './lobby-screen-types'
import type { LanguageCode } from '@/i18n/i18n-types'

// The Figma lists Spanish first
const languages: LanguageCode[] = ['es', 'en']

// Figma "Settings" (458:39801): a full-height sheet from the dashboard's gear, with the app's language under a section
// That folds as the lobby's invite folders do. Picking one keeps it over the browser's from then on
export function SettingsSheet(props: SettingsSheetProps) {
  const { i18n, t } = useTranslation()
  const settings = useSettingsStore()
  const [isLanguageOpen, setIsLanguageOpen] = createSignal(true)
  const [resolvedLanguage, setResolvedLanguage] = createSignal(i18n.resolvedLanguage ?? i18n.language)

  onSettled(() => {
    function handleLanguageChanged() {
      setResolvedLanguage(i18n.resolvedLanguage ?? i18n.language)
    }

    i18n.on('languageChanged', handleLanguageChanged)

    return () => {
      i18n.off('languageChanged', handleLanguageChanged)
    }
  })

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
            <For each={languages}>
              {(language) => {
                return (
                  <Checkbox
                    checked={resolvedLanguage() === language}
                    label={t(`settings.languages.${language}`)}
                    style={[text.heading3Medium, styles.option]}
                    onCheckedChange={(checked) => {
                      // The current one stays checked: there's always a language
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
