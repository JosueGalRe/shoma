import { For, Show } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'

import { landingLayout, landingType } from '../landing-styles'
import { viewTransition } from '../view-transition'

import { LoomPhonePreview } from './loom-phone-preview'

import type { PhoneScene } from './loom-phone-preview'
import type { StyleXStyles } from '@stylexjs/stylex'

export interface WalkthroughSectionProps {
  readonly style?: StyleXStyles
}

const chapters = [
  {
    detail: 'Pick a mode, invite friends, and set your primary and secondary roles.',
    id: 'lobby',
    kicker: '01 · Lobby',
    title: 'Build your party from the couch',
  },
  {
    detail: 'Start matchmaking from your phone and follow the live queue timer.',
    id: 'queue',
    kicker: '02 · Queue',
    title: 'Step away while matchmaking runs',
  },
  {
    detail: 'Get a sound or vibration alert on your phone when a match is ready.',
    id: 'match-found',
    kicker: '03 · Ready Check',
    title: 'Accept the pop in one tap',
  },
  {
    detail: 'Ban and pick champions, swap runes, spells and skins, or take a champion from the ARAM bench.',
    id: 'champ-select',
    kicker: '04 · Champ Select',
    title: 'Lock in before you walk back',
  },
] as const

export function WalkthroughSection(props: WalkthroughSectionProps) {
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
      <span {...attrs(landingType.eyebrow)}>Every pre-game moment</span>

      <h2 id="walkthrough-title" {...attrs(landingType.displaySection, styles.title)}>
        From lobby invite to champion lock-in.
      </h2>

      <div {...attrs(styles.grid)}>
        <div aria-label="Walkthrough chapters" aria-orientation="vertical" role="tablist" {...attrs(styles.list)}>
          <For each={chapters}>
            {(chapter, index) => {
              const selected = () => {
                return scene() === chapter.id
              }

              return (
                <button
                  aria-controls="loom-stage"
                  aria-selected={selected() ? 'true' : 'false'}
                  id={`chapter-${chapter.id}`}
                  role="tab"
                  tabindex={selected() ? 0 : -1}
                  type="button"
                  {...attrs(styles.tab, selected() && styles.active)}
                  onClick={() => {
                    select(chapter.id)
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

                      select(next.id)
                      document.getElementById(`chapter-${next.id}`)?.focus()
                    }
                  }}
                >
                  <span {...attrs(landingType.metaLabel, styles.kicker, selected() && styles.highlight)}>
                    {chapter.kicker}

                    <Show when={selected()}>
                      <span aria-hidden="true" data-chapter-indicator {...attrs(styles.diamond)} />
                    </Show>
                  </span>

                  <span {...attrs(landingType.subheading)}>{chapter.title}</span>

                  <span {...attrs(landingType.bodyCompact)}>{chapter.detail}</span>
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
