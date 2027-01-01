import { For, Show } from '@solidjs/web'

import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'
import { LINKS } from '../landing-data'
import { landingActions, landingLayout } from '../landing-styles'
import { useSectionNavigation } from '../section-navigation'

import { BrandIcon } from './brand-icon'
import { LanguageSwitcher } from './language-switcher'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface SiteHeaderProps {
  readonly style?: StyleXStyles
}

const links = ['how-it-works', 'security', 'faq'] as const

export function SiteHeader(props: SiteHeaderProps) {
  const activeSection = useSectionNavigation()
  const messages = useMessages()

  return (
    <header data-site-header {...attrs(styles.header, props.style)}>
      <div {...attrs(landingLayout.container, styles.inner)}>
        <a href="#top" {...attrs(landingLayout.brandLink, styles.brand)}>
          <BrandIcon name="shoma" size={28} />
          Sho’ma
        </a>

        <nav aria-label={messages().header.primary} {...attrs(styles.links)}>
          <For each={links}>
            {(link) => {
              const active = () => {
                return activeSection() === link
              }

              return (
                <a
                  aria-current={active() ? 'location' : undefined}
                  href={`#${link}`}
                  {...attrs(landingActions.navLink, styles.link, active() && styles.active)}
                >
                  {messages().header[link]}

                  <Show when={active()}>
                    <span aria-hidden="true" data-nav-indicator {...attrs(styles.diamond)} />
                  </Show>
                </a>
              )
            }}
          </For>
        </nav>

        <div {...attrs(styles.actions)}>
          <a href={LINKS.app} rel="noreferrer" target="_blank" {...attrs(landingActions.navLink, styles.link, styles.app)}>
            {messages().header.open}
          </a>

          <LanguageSwitcher label={messages().header.language} />

          <a
            aria-current={activeSection() === 'download' ? 'location' : undefined}
            href="#download"
            {...attrs(styles.cta, activeSection() === 'download' && styles.activeCta)}
          >
            {messages().header.download}
          </a>
        </div>
      </div>
    </header>
  )
}

const narrow = '@media (max-width: 960px)'
const styles = create({
  actions: { alignItems: 'center', display: 'flex', gap: { default: 20, [narrow]: 8 } },
  active: { color: { ':hover': '#dcc99a', default: '#dcc99a' } },
  activeCta: {
    backgroundColor: { ':hover': 'rgb(220 201 154 / 18%)', default: 'rgb(220 201 154 / 10%)' },
    borderColor: '#dcc99a',
    color: '#dcc99a',
  },
  app: { display: { '@media (max-width: 680px)': 'none', default: 'inline-flex' } },
  brand: { fontSize: { default: '1.5rem', [narrow]: '1.25rem' }, gap: { default: 10, [narrow]: 6 } },
  cta: {
    alignItems: 'center',
    backgroundColor: { ':hover': 'rgb(81 148 167 / 22%)', default: 'rgb(81 148 167 / 12%)' },
    borderColor: color.borderStrong,
    borderStyle: 'solid',
    borderWidth: 1,
    display: 'inline-flex',
    fontFamily: font.display,
    fontSize: '0.75rem',
    justifyContent: 'center',
    letterSpacing: { default: '0.12em', [narrow]: '0.06em' },
    minHeight: { '@media (max-width: 760px)': 44, default: 36 },
    minWidth: { default: '7.75rem', [narrow]: '6.5rem' },
    paddingInline: { default: 16, [narrow]: 12 },
    textTransform: 'uppercase',
    transitionDuration: '150ms',
    transitionProperty: 'background-color, border-color, color',
    whiteSpace: 'nowrap',
  },
  diamond: {
    backgroundColor: '#dcc99a',
    boxShadow: '0 0 8px rgb(220 201 154 / 55%)',
    height: 6,
    left: '50%',
    pointerEvents: 'none',
    position: 'absolute',
    top: 'calc(100% + 6px)',
    transform: 'translateX(-50%) rotate(45deg)',
    width: 6,
  },
  header: {
    backdropFilter: 'blur(12px)',
    backgroundColor: 'rgb(9 15 21 / 80%)',
    borderBottomColor: 'rgb(146 180 195 / 16%)',
    borderBottomStyle: 'solid',
    borderBottomWidth: 1,
    insetInline: 0,
    position: 'fixed',
    top: 0,
    zIndex: 30,
  },
  inner: { alignItems: 'center', display: 'flex', height: 70, justifyContent: 'space-between' },
  link: {
    fontSize: { default: '0.8125rem', [narrow]: '0.75rem' },
    letterSpacing: { default: '0.1em', [narrow]: '0.04em' },
    position: 'relative',
  },
  links: { display: { '@media (max-width: 780px)': 'none', default: 'flex' }, gap: { default: 32, [narrow]: 14 } },
})
