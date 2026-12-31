import { createSignal } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { CONDUIT_VERSION, LINKS } from '../landing-data'
import { landingActions, landingLayout, landingType } from '../landing-styles'
import { viewTransition } from '../view-transition'

import { BrandIcon } from './brand-icon'
import { ConduitWindowPreview } from './conduit-window-preview'
import { GoldOrnament } from './gold-ornament'
import { LoomPhonePreview } from './loom-phone-preview'

import type { PhoneScene } from './loom-phone-preview'
import type { StyleXStyles } from '@stylexjs/stylex'

export interface HeroSectionProps {
  readonly style?: StyleXStyles
}

const hints = {
  'champ-select': 'Choose a champion and lock in your pick.',
  lobby: 'Select Find match to try another ready check.',
  'match-found': 'Select Accept on the phone to jump into Champ Select.',
  queue: 'Select Quit to return to the lobby.',
} as const

export function HeroSection(props: HeroSectionProps) {
  const [scene, setScene] = createSignal<PhoneScene>('match-found')

  return (
    <section aria-labelledby="hero-title" id="top" {...attrs(styles.hero, props.style)}>
      <div {...attrs(landingLayout.container, styles.intro)}>
        <GoldOrnament style={styles.ornament}>
          <span {...attrs(landingType.eyebrow, styles.version)}>Conduit {CONDUIT_VERSION} · Windows &amp; macOS</span>
        </GoldOrnament>

        <h1 id="hero-title" {...attrs(landingType.displayHero, styles.title)}>
          The League client, untethered.
        </h1>

        <p {...attrs(landingType.bodyLead, styles.lead)}>
          Accept queue pops, pick and ban champions, swap runes, and chat with your party from your phone. Sho’ma connects you
          to the League client on your computer.
        </p>

        <div {...attrs(styles.actions)}>
          <a href="#download" {...attrs(landingActions.primaryLink)}>
            Download Conduit
          </a>

          <a href={LINKS.app} rel="noreferrer" target="_blank" {...attrs(landingActions.secondaryLink)}>
            Open Loom on phone
          </a>
        </div>

        <div {...attrs(styles.platforms)}>
          <span {...attrs(styles.note)}>
            <BrandIcon name="windows" size={14} />
            Windows x64
          </span>

          <span aria-hidden="true" {...attrs(styles.dot)} />

          <span {...attrs(styles.note)}>
            <BrandIcon name="apple" size={14} />
            macOS Apple Silicon
          </span>

          <span aria-hidden="true" {...attrs(styles.dot, styles.lastDot)} />

          <span {...attrs(styles.note, styles.security)}>
            <Icon name="sentinel" size={14} />
            End-to-end encrypted · MIT
          </span>
        </div>
      </div>

      <div {...attrs(landingLayout.container)}>
        <div {...attrs(styles.stage)}>
          <ConduitWindowPreview style={styles.desktop} />

          <LoomPhonePreview
            initialChampion="Jinx"
            scene={scene()}
            style={styles.phone}
            onSceneChange={(next) => {
              viewTransition('hero', () => {
                setScene(next === 'queue' ? 'match-found' : next)
              })
            }}
          />
        </div>

        <p data-hero-hint {...attrs(landingType.bodyCompact, styles.caption)}>
          Interactive preview · {hints[scene()]}
        </p>
      </div>
    </section>
  )
}

const stacked = '@media (max-width: 860px)'
const mobile = '@media (max-width: 580px)'

const styles = create({
  actions: {
    display: 'grid',
    gap: { default: 16, [mobile]: 12 },
    gridTemplateColumns: { default: 'auto auto', [mobile]: 'minmax(0, 1fr)' },
    marginTop: { default: 12, [mobile]: 4 },
    width: { default: 'auto', [mobile]: 'min(100%, 340px)' },
  },
  caption: { color: '#9db8c4', fontSize: '0.875rem', marginTop: { default: 40, [stacked]: 20 }, textAlign: 'center' },
  desktop: { maxWidth: 608 },
  dot: { backgroundColor: 'rgb(220 201 154 / 50%)', borderRadius: '50%', height: 4, width: 4 },
  hero: {
    backgroundImage: `radial-gradient(ellipse at 50% 0%, rgb(81 148 167 / 24%), transparent 62%),
      linear-gradient(180deg, rgb(7 12 17 / 66%), rgb(12 21 30 / 60%) 45%, ${color.background} 88%),
      url("/backgrounds/dashboard.webp")`,
    backgroundPosition: 'center top, center, center 22%',
    backgroundRepeat: 'no-repeat',
    backgroundSize: '100% 520px, cover, cover',
    paddingBottom: 'clamp(56px, 7vw, 96px)',
    paddingTop: 'clamp(106px, 12vw, 156px)',
  },
  intro: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: { default: 20, [mobile]: 14 },
    textAlign: 'center',
  },
  lastDot: { display: { default: 'block', [mobile]: 'none' } },
  lead: { maxWidth: 620, textWrap: 'pretty' },
  note: { alignItems: 'center', display: 'inline-flex', gap: 6, justifyContent: 'center' },
  ornament: { maxWidth: 520 },
  phone: {
    maxWidth: { default: 288, [stacked]: 320 },
  },
  platforms: {
    alignItems: 'center',
    color: '#c0d3dc',
    columnGap: 14,
    display: 'flex',
    flexWrap: 'wrap',
    fontSize: '0.875rem',
    justifyContent: 'center',
    marginTop: 6,
    rowGap: 4,
  },
  security: { width: { default: 'auto', [mobile]: '100%' } },
  stage: {
    alignItems: 'center',
    display: 'grid',
    gap: 28,
    gridTemplateColumns: { default: 'minmax(0, 608px) 288px', [stacked]: 'minmax(0, 1fr)' },
    justifyContent: 'center',
    justifyItems: { default: 'start', [stacked]: 'center' },
    marginTop: 'clamp(32px, 5vw, 72px)',
  },
  title: { maxWidth: 780, textWrap: 'balance' },
  version: { letterSpacing: { default: '0.18em', [mobile]: '0.1em' } },
})
