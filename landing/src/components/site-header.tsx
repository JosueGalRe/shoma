import { For, Show } from '@solidjs/web'

import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { LINKS } from '../landing-data'
import { landingActions, landingLayout } from '../landing-styles'
import { useSectionNavigation } from '../section-navigation'

import { BrandIcon } from './brand-icon'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface SiteHeaderProps {
  readonly style?: StyleXStyles
}

const links = [
  { id: 'how-it-works', label: 'How it works' },
  { id: 'security', label: 'Security' },
  { id: 'faq', label: 'FAQ' },
] as const

export function SiteHeader(props: SiteHeaderProps) {
  const activeSection = useSectionNavigation()

  return (
    <header data-site-header {...attrs(styles.header, props.style)}>
      <div {...attrs(landingLayout.container, styles.inner)}>
        <a href="#top" {...attrs(landingLayout.brandLink)}>
          <BrandIcon name="shoma" size={28} />
          Sho’ma
        </a>

        <nav aria-label="Primary" {...attrs(styles.links)}>
          <For each={links}>
            {(link) => {
              const active = () => {
                return activeSection() === link.id
              }

              return (
                <a
                  aria-current={active() ? 'location' : undefined}
                  href={`#${link.id}`}
                  {...attrs(landingActions.navLink, styles.link, active() && styles.active)}
                >
                  {link.label}

                  <Show when={active()}>
                    <span aria-hidden="true" data-nav-indicator {...attrs(styles.diamond)} />
                  </Show>
                </a>
              )
            }}
          </For>
        </nav>

        <div {...attrs(styles.actions)}>
          <a href={LINKS.app} rel="noreferrer" target="_blank" {...attrs(landingActions.navLink, styles.app)}>
            Open Loom
          </a>

          <a
            aria-current={activeSection() === 'download' ? 'location' : undefined}
            href="#download"
            {...attrs(styles.cta, activeSection() === 'download' && styles.activeCta)}
          >
            Download
          </a>
        </div>
      </div>
    </header>
  )
}

const styles = create({
  actions: { alignItems: 'center', display: 'flex', gap: 20 },
  active: { color: { ':hover': '#dcc99a', default: '#dcc99a' } },
  activeCta: {
    backgroundColor: { ':hover': 'rgb(220 201 154 / 18%)', default: 'rgb(220 201 154 / 10%)' },
    borderColor: '#dcc99a',
    color: '#dcc99a',
  },
  app: { display: { '@media (max-width: 680px)': 'none', default: 'inline-flex' } },
  cta: {
    alignItems: 'center',
    backgroundColor: { ':hover': 'rgb(81 148 167 / 22%)', default: 'rgb(81 148 167 / 12%)' },
    borderColor: color.borderStrong,
    borderStyle: 'solid',
    borderWidth: 1,
    display: 'inline-flex',
    fontFamily: font.display,
    fontSize: '0.75rem',
    letterSpacing: '0.12em',
    minHeight: { '@media (max-width: 760px)': 44, default: 36 },
    paddingInline: 14,
    textTransform: 'uppercase',
    transitionDuration: '150ms',
    transitionProperty: 'background-color, border-color, color',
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
  link: { position: 'relative' },
  links: { display: { '@media (max-width: 780px)': 'none', default: 'flex' }, gap: 32 },
})
