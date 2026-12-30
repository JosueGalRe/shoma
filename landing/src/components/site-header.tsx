import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { LINKS } from '../landing-data'
import { landingActions, landingLayout } from '../landing-styles'

import { BrandIcon } from './brand-icon'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface SiteHeaderProps {
  readonly style?: StyleXStyles
}

export function SiteHeader(props: SiteHeaderProps) {
  return (
    <header {...attrs(styles.header, props.style)}>
      <div {...attrs(landingLayout.container, styles.inner)}>
        <a href="#top" {...attrs(landingLayout.brandLink)}>
          <BrandIcon name="shoma" size={28} />
          Sho’ma
        </a>

        <nav aria-label="Primary" {...attrs(styles.links)}>
          <a href="#how-it-works" {...attrs(landingActions.navLink)}>
            How it works
          </a>

          <a href="#security" {...attrs(landingActions.navLink)}>
            Security
          </a>

          <a href="#faq" {...attrs(landingActions.navLink)}>
            FAQ
          </a>
        </nav>

        <div {...attrs(styles.actions)}>
          <a href={LINKS.app} rel="noreferrer" target="_blank" {...attrs(landingActions.navLink, styles.app)}>
            Open Loom
          </a>

          <a href="#download" {...attrs(styles.cta)}>
            Download
          </a>
        </div>
      </div>
    </header>
  )
}

const styles = create({
  actions: { alignItems: 'center', display: 'flex', gap: 20 },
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
    transitionProperty: 'background-color',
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
  links: { display: { '@media (max-width: 780px)': 'none', default: 'flex' }, gap: 32 },
})
