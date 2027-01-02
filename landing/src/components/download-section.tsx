import { Chip } from '@shoma/ui/chip'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'
import { LINKS } from '../landing-data'
import { landingActions, landingLayout, landingType } from '../landing-styles'

import { BracketFrame } from './bracket-frame'
import { BrandIcon } from './brand-icon'
import { GoldOrnament } from './gold-ornament'
import { QrCodeSvg } from './qr-code-svg'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface DownloadSectionProps {
  readonly style?: StyleXStyles
}

export function DownloadSection(props: DownloadSectionProps) {
  const messages = useMessages()

  return (
    <section
      aria-labelledby="download-title"
      id="download"
      {...attrs(landingLayout.containerNarrow, styles.section, props.style)}
    >
      <BracketFrame style={styles.card}>
        <div {...attrs(styles.heading)}>
          <Chip>{messages().download.eyebrow}</Chip>

          <h2 id="download-title" {...attrs(landingType.displayMedium, styles.title)}>
            {messages().download.title}
          </h2>

          <p {...attrs(landingType.body, styles.lead)}>{messages().download.lead}</p>
        </div>

        <div {...attrs(styles.columns)}>
          <div {...attrs(styles.installers)}>
            <a href={LINKS.windows} {...attrs(landingActions.primaryLink, styles.button)}>
              <BrandIcon name="windows" size={16} />

              <span>{messages().download.windows}</span>
            </a>

            <a href={LINKS.macos} {...attrs(landingActions.secondaryLink, styles.button)}>
              <BrandIcon name="apple" size={16} />

              <span>{messages().download.macos}</span>
            </a>

            <div {...attrs(styles.meta)}>
              <span>{messages().download.version}</span>

              <a href={LINKS.github} rel="noreferrer" target="_blank" {...attrs(styles.link)}>
                <BrandIcon name="github" size={14} />

                <span>{messages().download.source}</span>
              </a>

              <a href="#faq" {...attrs(styles.link)}>
                {messages().download.securityWarning}
              </a>
            </div>
          </div>

          <GoldOrnament orientation="vertical" style={styles.divider} />

          <div {...attrs(styles.qr)}>
            <QrCodeSvg label={messages().download.qr} value={LINKS.app} />

            <a href={LINKS.app} rel="noreferrer" target="_blank" {...attrs(styles.link)}>
              app.shoma.lol
              <Icon name="arrow-right" size={12} />
            </a>
          </div>
        </div>
      </BracketFrame>
    </section>
  )
}

const mobile = '@media (max-width: 760px)'

const styles = create({
  button: {
    letterSpacing: { default: '0.09em', [mobile]: '0.04em' },
    paddingLeft: { default: 22, [mobile]: 'clamp(8px, 2.5vw, 18px)' },
    paddingRight: { default: 22, [mobile]: 'clamp(8px, 2.5vw, 18px)' },
    width: '100%',
  },
  card: {
    paddingBottom: 'clamp(36px, 5vw, 56px)',
    paddingLeft: 'clamp(20px, 5vw, 52px)',
    paddingRight: 'clamp(20px, 5vw, 52px)',
    paddingTop: 'clamp(36px, 5vw, 56px)',
  },
  columns: {
    alignItems: 'center',
    display: 'grid',
    gap: 28,
    gridTemplateColumns: { default: 'minmax(0, 1fr) auto auto', [mobile]: 'minmax(0, 1fr)' },
    marginTop: { default: 36, [mobile]: 24 },
  },
  divider: { display: { default: 'flex', [mobile]: 'none' }, minHeight: 140 },
  heading: { alignItems: 'center', display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'center' },
  installers: { display: 'grid', gap: 12, gridTemplateColumns: 'minmax(0, 1fr)' },
  lead: { maxWidth: 540, textWrap: 'pretty' },
  link: {
    alignItems: 'center',
    color: { ':hover': color.text, default: color.textAction },
    display: 'inline-flex',
    fontFamily: font.display,
    fontSize: '0.75rem',
    gap: 6,
    letterSpacing: '0.1em',
    minHeight: 28,
    textTransform: 'uppercase',
    transitionDuration: '150ms',
    transitionProperty: 'color',
  },
  meta: {
    alignItems: { default: 'flex-start', [mobile]: 'center' },
    color: '#a7c0cc',
    display: 'flex',
    flexDirection: 'column',
    fontSize: '0.875rem',
    gap: 8,
    marginTop: 6,
    textAlign: { default: 'left', [mobile]: 'center' },
    textWrap: 'balance',
  },
  qr: { alignItems: 'center', display: 'flex', flexDirection: 'column', gap: 10 },
  section: { paddingBottom: 'clamp(24px, 5vw, 84px)', paddingTop: 'clamp(24px, 5vw, 84px)' },
  title: { textWrap: 'balance' },
})
