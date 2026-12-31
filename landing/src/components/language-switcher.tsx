import { For } from '@solidjs/web'
import { useContext } from 'solid-js'

import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { SUPPORTED_LOCALES } from '../i18n/i18n-types'
import { LocaleContext } from '../i18n/locale'
import { landingActions } from '../landing-styles'

interface LanguageSwitcherProps {
  readonly label: string
}

export function LanguageSwitcher(props: LanguageSwitcherProps) {
  const { locale, setLocale } = useContext(LocaleContext)

  return (
    <div aria-label={props.label} role="group" {...attrs(styles.group)}>
      <For each={SUPPORTED_LOCALES}>
        {(language) => {
          return (
            <button
              aria-pressed={locale() === language ? 'true' : 'false'}
              lang={language}
              type="button"
              {...attrs(landingActions.navLink, styles.choice, locale() === language && styles.selected)}
              onClick={() => {
                setLocale(language)
              }}
            >
              {language.toUpperCase()}
            </button>
          )
        }}
      </For>
    </div>
  )
}

const mobile = '@media (max-width: 760px)'
const styles = create({
  choice: {
    backgroundColor: { ':hover': 'rgb(81 148 167 / 12%)', default: 'transparent' },
    cursor: 'pointer',
    minHeight: { default: 36, [mobile]: 44 },
    outlineOffset: -2,
    transitionProperty: 'background-color, color',
    width: { default: 36, [mobile]: 44 },
  },
  group: { boxShadow: `inset 0 0 0 1px ${color.border}`, display: 'flex', flexShrink: 0 },
  selected: {
    backgroundColor: { ':hover': 'rgb(220 201 154 / 18%)', default: 'rgb(220 201 154 / 10%)' },
    color: { ':hover': '#dcc99a', default: '#dcc99a' },
  },
})
