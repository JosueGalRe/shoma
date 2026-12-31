import { For } from '@solidjs/web'

import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { landingLayout, landingType } from '../landing-styles'

import type { LandingMessages } from '../i18n/i18n-types'

const featureIcons = ['dashboard', 'success', 'champion', 'rune', 'switch', 'chat'] as const

export interface ArchitectureSectionProps {
  readonly copy: LandingMessages['architecture']
}

export function ArchitectureSection(props: ArchitectureSectionProps) {
  return (
    <section aria-labelledby="security-title" id="security" {...attrs(landingLayout.container, landingLayout.chapter)}>
      <div {...attrs(styles.heading)}>
        <span {...attrs(landingType.eyebrow)}>{props.copy.eyebrow}</span>

        <h2 id="security-title" {...attrs(landingType.displaySection)}>
          {props.copy.title}
        </h2>

        <p {...attrs(landingType.body, styles.lead)}>{props.copy.lead}</p>
      </div>

      <div {...attrs(styles.strip)}>
        <div {...attrs(styles.node)}>
          <span {...attrs(landingType.metaLabel)}>{props.copy.loom.label}</span>

          <h3 {...attrs(landingType.subheading)}>Loom</h3>

          <p {...attrs(landingType.bodyCompact)}>{props.copy.loom.description}</p>
        </div>

        <span aria-hidden="true" {...attrs(styles.connector)}>
          <span {...attrs(landingType.eyebrow, styles.badge)}>↔ WSS</span>
        </span>

        <div {...attrs(styles.node, styles.relay)}>
          <span {...attrs(landingType.metaLabel)}>{props.copy.leyline.label}</span>

          <h3 {...attrs(landingType.subheading)}>Leyline</h3>

          <p {...attrs(landingType.bodyCompact)}>{props.copy.leyline.description}</p>
        </div>

        <span aria-hidden="true" {...attrs(styles.connector)}>
          <span {...attrs(landingType.eyebrow, styles.badge)}>WSS ↔</span>
        </span>

        <div {...attrs(styles.node)}>
          <span {...attrs(landingType.metaLabel)}>{props.copy.conduit.label}</span>

          <h3 {...attrs(landingType.subheading)}>Conduit</h3>

          <p {...attrs(landingType.bodyCompact)}>{props.copy.conduit.description}</p>
        </div>
      </div>

      <div {...attrs(styles.features)}>
        <For each={props.copy.features} keyed={false}>
          {(feature, index) => {
            return (
              <div {...attrs(styles.item)}>
                <span {...attrs(styles.icon)}>
                  <Icon name={featureIcons[index]} size={20} />
                </span>

                <div>
                  <h3 {...attrs(landingType.subheading, styles.label)}>{feature().title}</h3>

                  <p {...attrs(landingType.bodyCompact)}>{feature().description}</p>
                </div>
              </div>
            )
          }}
        </For>
      </div>
    </section>
  )
}

const stacked = '@media (max-width: 860px)'

const styles = create({
  badge: {
    backgroundColor: color.panel,
    borderColor: color.border,
    borderStyle: 'solid',
    borderWidth: 1,
    fontSize: '0.6875rem',
    paddingBlock: 4,
    paddingInline: 10,
    whiteSpace: 'nowrap',
  },
  connector: {
    alignItems: 'center',
    backgroundImage: 'linear-gradient(rgb(81 148 167 / 45%), rgb(81 148 167 / 45%))',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
    backgroundSize: '100% 1px',
    display: { default: 'flex', [stacked]: 'none' },
    justifyContent: 'center',
  },
  features: {
    columnGap: 48,
    display: 'grid',
    gridTemplateColumns: { '@media (max-width: 780px)': 'minmax(0, 1fr)', default: 'repeat(2, minmax(0, 1fr))' },
    marginTop: 56,
  },
  heading: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    textAlign: 'center',
    textWrap: 'balance',
  },
  icon: {
    alignItems: 'center',
    backgroundColor: 'rgb(81 148 167 / 12%)',
    borderColor: 'rgb(81 148 167 / 36%)',
    borderStyle: 'solid',
    borderWidth: 1,
    color: '#dcc99a',
    display: 'inline-flex',
    flexShrink: 0,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  item: {
    alignItems: 'flex-start',
    borderBottomColor: 'rgb(58 105 119 / 32%)',
    borderBottomStyle: 'solid',
    borderBottomWidth: 1,
    display: 'flex',
    gap: 16,
    paddingBlock: 20,
  },
  label: { fontSize: '1rem', letterSpacing: '0.05em', marginBottom: 6, textTransform: 'uppercase' },
  lead: { maxWidth: 560 },
  node: {
    backgroundColor: 'rgb(9 15 21 / 70%)',
    borderColor: 'rgb(58 105 119 / 50%)',
    borderStyle: 'solid',
    borderWidth: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: 24,
  },
  relay: {
    backgroundImage: 'linear-gradient(180deg, rgb(20 33 41 / 92%), rgb(9 15 21 / 90%))',
    borderColor: color.borderStrong,
  },
  strip: {
    display: 'grid',
    gridTemplateColumns: { default: '1fr 11% 1fr 11% 1fr', [stacked]: 'minmax(0, 1fr)' },
    marginTop: 48,
    rowGap: 16,
  },
})
