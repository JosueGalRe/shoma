import { For, Show } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'
import { landingLayout, landingType } from '../landing-styles'
import { viewTransition } from '../view-transition'

import { LoomPhonePreview } from './loom-phone-preview'

import type { PhoneScene } from './loom-phone-preview'
import type { StyleXStyles } from '@stylexjs/stylex'

export interface WalkthroughSectionProps {
  readonly style?: StyleXStyles
}

const chapters = ['lobby', 'queue', 'match-found', 'champ-select'] as const

export function WalkthroughSection(props: WalkthroughSectionProps) {
  const messages = useMessages()
  const [scene, setScene] = createSignal<PhoneScene>('lobby')

  function select(next: PhoneScene) {
    viewTransition('walkthrough', () => {
      setScene(next)
    })
  }

  return (
    <section
      aria-labelledby="walkthrough-title"
      id="how-it-works"
      {...attrs(landingLayout.container, landingLayout.chapter, props.style)}
    >
      <span {...attrs(landingType.eyebrow)}>{messages().walkthrough.eyebrow}</span>

      <h2 id="walkthrough-title" {...attrs(landingType.displaySection, styles.title)}>
        {messages().walkthrough.title}
      </h2>

      <div {...attrs(styles.grid)}>
        <div aria-label={messages().walkthrough.label} aria-orientation="vertical" role="tablist" {...attrs(styles.list)}>
          <For each={chapters}>
            {(chapter, index) => {
              const copy = () => {
                return messages().walkthrough.chapters[index()]
              }
              const selected = () => {
                return scene() === chapter
              }

              return (
                <button
                  aria-controls="loom-stage"
                  aria-selected={selected() ? 'true' : 'false'}
                  id={`chapter-${chapter}`}
                  role="tab"
                  tabindex={selected() ? 0 : -1}
                  type="button"
                  {...attrs(styles.tab, selected() && styles.active)}
                  onClick={() => {
                    select(chapter)
                  }}
                  onKeyDown={(event) => {
                    const last = chapters.length - 1
                    const destinations = {
                      ArrowDown: index() === last ? 0 : index() + 1,
                      ArrowUp: index() === 0 ? last : index() - 1,
                      End: last,
                      Home: 0,
                    }

                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
                      event.preventDefault()

                      const next = chapters[destinations[event.key]]

                      select(next)
                      document.getElementById(`chapter-${next}`)?.focus()
                    }
                  }}
                >
                  <span {...attrs(landingType.metaLabel, styles.kicker, selected() && styles.highlight)}>
                    {copy().kicker}

                    <Show when={selected()}>
                      <span aria-hidden="true" data-chapter-indicator {...attrs(styles.diamond)} />
                    </Show>
                  </span>

                  <span {...attrs(landingType.subheading)}>{copy().title}</span>

                  <span {...attrs(landingType.bodyCompact)}>{copy().detail}</span>
                </button>
              )
            }}
          </For>
        </div>

        <div aria-labelledby={`chapter-${scene()}`} id="loom-stage" role="tabpanel" {...attrs(styles.preview)}>
          <LoomPhonePreview initialChampion="Jinx" scene={scene()} onSceneChange={select} />
        </div>
      </div>
    </section>
  )
}

const styles = create({
  active: { backgroundColor: 'rgb(81 148 167 / 14%)' },
  diamond: { backgroundColor: 'currentColor', height: 7, transform: 'rotate(45deg)', width: 7 },
  grid: {
    alignItems: 'center',
    display: 'grid',
    gap: 'clamp(32px, 5vw, 64px)',
    gridTemplateColumns: { '@media (max-width: 740px)': 'minmax(0, 1fr)', default: 'minmax(0, 1.15fr) minmax(288px, 0.85fr)' },
    marginTop: 44,
  },
  highlight: { color: '#dcc99a' },
  kicker: { alignItems: 'center', display: 'flex', justifyContent: 'space-between', letterSpacing: '0.14em', width: '100%' },
  list: { borderTopColor: 'rgb(58 105 119 / 36%)', borderTopStyle: 'solid', borderTopWidth: 1 },
  preview: { display: 'flex', justifyContent: 'center', minWidth: 0 },
  tab: {
    backgroundColor: { ':hover': 'rgb(81 148 167 / 9%)', default: 'transparent' },
    borderBottomColor: 'rgb(58 105 119 / 36%)',
    borderBottomStyle: 'solid',
    borderBottomWidth: 1,
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    paddingBlock: 20,
    paddingInline: 18,
    textAlign: 'left',
    transitionDuration: '160ms',
    transitionProperty: 'background-color',
    width: '100%',
  },
  title: { marginTop: 12, maxWidth: 620, textWrap: 'balance' },
})
