import { For } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { landingLayout, landingType } from '../landing-styles'

import type { LandingMessages } from '../i18n/i18n-types'

export interface FaqSectionProps {
  readonly copy: LandingMessages['faq']
}

export function FaqSection(props: FaqSectionProps) {
  const [open, setOpen] = createSignal<number | null>(0)

  return (
    <section aria-labelledby="faq-title" id="faq" {...attrs(landingLayout.containerNarrow, styles.section)}>
      <span {...attrs(landingType.eyebrow)}>{props.copy.eyebrow}</span>

      <h2 id="faq-title" {...attrs(landingType.displaySection, styles.title)}>
        {props.copy.title}
      </h2>

      <div {...attrs(styles.list)}>
        <For each={props.copy.entries} keyed={false}>
          {(entry, index) => {
            const expanded = () => {
              return open() === index
            }

            return (
              <div {...attrs(styles.item)}>
                <h3>
                  <button
                    aria-controls={`faq-answer-${index}`}
                    aria-expanded={expanded() ? 'true' : 'false'}
                    type="button"
                    {...attrs(landingType.subheading, styles.trigger)}
                    onClick={() => {
                      setOpen(expanded() ? null : index)
                    }}
                  >
                    <span>{entry().question}</span>

                    <Icon name="arrow-down" size={18} style={[styles.chevron, expanded() && styles.rotated]} />
                  </button>
                </h3>

                <div
                  aria-hidden={expanded() ? 'false' : 'true'}
                  id={`faq-answer-${index}`}
                  {...attrs(styles.panel, expanded() && styles.expanded)}
                >
                  <div {...attrs(styles.clip)}>
                    <p {...attrs(landingType.bodyCompact, styles.answer)}>{entry().answer}</p>
                  </div>
                </div>
              </div>
            )
          }}
        </For>
      </div>
    </section>
  )
}

const styles = create({
  answer: { overflowWrap: 'anywhere', paddingBottom: 20, paddingRight: 24, whiteSpace: 'pre-line' },
  chevron: { color: color.textAction, transitionDuration: '180ms', transitionProperty: 'transform' },
  clip: { minHeight: 0, overflow: 'hidden' },
  expanded: { gridTemplateRows: '1fr', opacity: 1 },
  item: { borderBottomColor: 'rgb(58 105 119 / 45%)', borderBottomStyle: 'solid', borderBottomWidth: 1 },
  list: { borderTopColor: 'rgb(58 105 119 / 45%)', borderTopStyle: 'solid', borderTopWidth: 1 },
  panel: {
    display: 'grid',
    gridTemplateRows: '0fr',
    opacity: 0,
    transitionDuration: '180ms',
    transitionProperty: 'grid-template-rows, opacity',
  },
  rotated: { transform: 'rotate(180deg)' },
  section: { paddingBottom: 'clamp(56px, 7vw, 96px)', paddingTop: 'clamp(56px, 7vw, 96px)' },
  title: { marginBottom: 28, marginTop: 10 },
  trigger: {
    alignItems: 'center',
    color: { ':hover': color.textAction, default: color.text },
    cursor: 'pointer',
    display: 'flex',
    fontSize: '1.0625rem',
    gap: 16,
    justifyContent: 'space-between',
    letterSpacing: '0.03em',
    paddingBlock: 20,
    textAlign: 'left',
    transitionDuration: '150ms',
    transitionProperty: 'color',
    width: '100%',
  },
})
