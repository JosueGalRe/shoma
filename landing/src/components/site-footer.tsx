import { Icon } from '@shoma/ui/icon'
import { attrs, create } from '@stylexjs/stylex'

import { LINKS } from '../landing-data'
import { landingActions, landingLayout } from '../landing-styles'

import { BrandIcon } from './brand-icon'

import type { LandingMessages } from '../i18n/i18n-types'

export interface SiteFooterProps {
  readonly copy: LandingMessages['footer']
}

export function SiteFooter(props: SiteFooterProps) {
  return (
    <footer {...attrs(styles.footer)}>
      <div {...attrs(landingLayout.container)}>
        <div {...attrs(styles.top)}>
          <a href="#top" {...attrs(landingLayout.brandLink, styles.brand)}>
            <BrandIcon name="shoma" size={24} />
            Sho’ma
          </a>

          <nav aria-label={props.copy.resources} {...attrs(styles.links)}>
            <a href={LINKS.app} rel="noreferrer" target="_blank" {...attrs(landingActions.navLink)}>
              {props.copy.loom}
            </a>

            <a href={LINKS.releases} rel="noreferrer" target="_blank" {...attrs(landingActions.navLink)}>
              {props.copy.releases}
            </a>

            <a href={LINKS.github} rel="noreferrer" target="_blank" {...attrs(landingActions.navLink)}>
              GitHub (MIT)
            </a>
          </nav>
        </div>

        <p {...attrs(styles.disclaimer)}>
          <Icon name="info" size={14} style={styles.info} />

          {props.copy.disclaimer}
        </p>
      </div>
    </footer>
  )
}

const styles = create({
  brand: { fontSize: '1.25rem' },
  disclaimer: { color: '#9db8c4', fontSize: '0.8125rem', lineHeight: 1.6, marginTop: 20, maxWidth: 820 },
  footer: {
    borderTopColor: 'rgb(146 180 195 / 16%)',
    borderTopStyle: 'solid',
    borderTopWidth: 1,
    paddingBottom: 72,
    paddingTop: 40,
  },
  info: { display: 'inline', marginRight: 6, verticalAlign: '-2px' },
  links: { display: 'flex', flexWrap: 'wrap', gap: 24 },
  top: { alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between' },
})
