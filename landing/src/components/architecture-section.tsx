import { For } from '@solidjs/web'

import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { landingLayout, landingType } from '../landing-styles'

import type { FeatureCoverage } from '../landing-data'

export interface ArchitectureSectionProps {
  readonly features: readonly FeatureCoverage[]
}

export function ArchitectureSection(props: ArchitectureSectionProps) {
  return (
    <section aria-labelledby="security-title" id="security" {...attrs(landingLayout.container, landingLayout.chapter)}>
      <div {...attrs(styles.heading)}>
        <span {...attrs(landingType.eyebrow)}>End-to-end encryption</span>

        <h2 id="security-title" {...attrs(landingType.displaySection)}>
          Your client traffic stays between your devices.
        </h2>

        <p {...attrs(landingType.body, styles.lead)}>
          Only your phone and computer can read your picks and party chat. You don’t need to open a public port on your
          computer.
        </p>
      </div>

      <div {...attrs(styles.strip)}>
        <div {...attrs(styles.node)}>
          <span {...attrs(landingType.metaLabel)}>Mobile · Web app</span>

          <h3 {...attrs(landingType.subheading)}>Loom</h3>

          <p {...attrs(landingType.bodyCompact)}>Runs in your phone’s browser and encrypts your actions before sending them.</p>
        </div>

        <span aria-hidden="true" {...attrs(styles.connector)}>
          <span {...attrs(landingType.eyebrow, styles.badge)}>↔ WSS</span>
        </span>

        <div {...attrs(styles.node, styles.relay)}>
          <span {...attrs(landingType.metaLabel)}>Relay · WebSocket</span>

          <h3 {...attrs(landingType.subheading)}>Leyline</h3>

          <p {...attrs(landingType.bodyCompact)}>
            Connects the two devices and routes encrypted messages without the session key.
          </p>
        </div>

        <span aria-hidden="true" {...attrs(styles.connector)}>
          <span {...attrs(landingType.eyebrow, styles.badge)}>WSS ↔</span>
        </span>

        <div {...attrs(styles.node)}>
          <span {...attrs(landingType.metaLabel)}>Desktop · Native Rust</span>

          <h3 {...attrs(landingType.subheading)}>Conduit</h3>

          <p {...attrs(landingType.bodyCompact)}>
            Asks you to approve each new phone and sends your actions to the local League Client API.
          </p>
        </div>
      </div>

      <div {...attrs(styles.features)}>
        <For each={props.features}>
          {(feature) => {
            return (
              <div {...attrs(styles.item)}>
                <span {...attrs(styles.icon)}>
                  <Icon name={feature.icon} size={20} />
                </span>

                <div>
                  <h3 {...attrs(landingType.subheading, styles.label)}>{feature.title}</h3>

                  <p {...attrs(landingType.bodyCompact)}>{feature.description}</p>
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
