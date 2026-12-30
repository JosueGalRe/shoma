import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { findSkinOf, isSkinOwned } from '@/core/lcu/parsers/skins'
import { useTranslation } from '@/i18n'

import { ChromaPicker } from './chroma-picker'

import type { SkinCarouselProps } from './champ-select-screen-types'
import type { ChampionSkin } from '@/core/lcu/parsers/skins'

// Figma: 175 by 105 skins, 16 apart
const SKIN_WIDTH = 175
const SKIN_GAP = 16
// How far a swipe travels before it moves one skin
const SWIPE_PX = 40

// Figma "Carrousel": every skin of the champion, the one in view in the middle with its neighbors at the sides. The
// Arrows, a swipe or a tap on a neighbor bring the next one to the middle, and an owned one is picked on arrival. As in
// The client, one the player doesn't own can be looked at, greyed, while the pick stays on the last owned one
export function SkinCarousel(props: SkinCarouselProps) {
  const { t } = useTranslation()
  let swipeStart: number | null = null
  const [viewedId, setViewedId] = createSignal<number | undefined>(undefined)

  // A picked chroma keeps its skin in the middle
  const pickedId = createMemo(() => {
    return findSkinOf(props.skins, props.value)?.id ?? props.value
  })
  const position = createMemo(() => {
    const targetId = viewedId() ?? pickedId()
    const index = props.skins.findIndex(({ id }) => {
      return id === targetId
    })

    return Math.max(index, 0)
  })
  const viewed = createMemo(() => {
    return props.skins[position()]
  })
  const previous = createMemo(() => {
    return props.skins[position() - 1]
  })
  const next = createMemo(() => {
    return props.skins[position() + 1]
  })
  const unownedViewed = createMemo(() => {
    const current = viewed()

    return current && !isSkinOwned(current) ? current : undefined
  })

  function show(skin: ChampionSkin | undefined) {
    if (!skin) {
      return
    }

    setViewedId(skin.id)

    if (isSkinOwned(skin) && skin.id !== pickedId()) {
      props.onPick(skin.id)
    }
  }

  function readSwipe(distance: number) {
    if (distance > SWIPE_PX) {
      return previous()
    }

    return distance < -SWIPE_PX ? next() : undefined
  }

  // Nothing until the skins arrive, so the row opens on the picked one instead of sliding there
  return (
    <Show when={props.skins.length > 0}>
      <div {...attrs(styles.root)}>
        <div {...attrs(styles.stage)}>
          <div
            {...attrs(styles.viewport)}
            onPointerCancel={() => {
              swipeStart = null
            }}
            onPointerDown={(event) => {
              swipeStart = event.clientX
            }}
            onPointerUp={(event) => {
              const target = swipeStart === null ? undefined : readSwipe(event.clientX - swipeStart)

              swipeStart = null
              show(target)
            }}
          >
            <div {...attrs(styles.track, styles.offset(position() * (SKIN_WIDTH + SKIN_GAP) + SKIN_WIDTH / 2))}>
              <TileGroup
                aria-label={props.label}
                style={styles.group}
                value={[String(pickedId())]}
                // Tapping the picked skin again leaves no value; a skin not owned stays unpressed, only in view
                onValueChange={(values) => {
                  show(
                    props.skins.find(({ id }) => {
                      return String(id) === values[0]
                    }),
                  )
                }}
              >
                <For each={props.skins}>
                  {(skin) => {
                    return (
                      <Tile
                        image={communityDragonGameDataUrl(skin.splashPath)}
                        label={skin.name}
                        size="large"
                        style={!isSkinOwned(skin) && styles.notOwned}
                        value={String(skin.id)}
                      />
                    )
                  }}
                </For>
              </TileGroup>
            </div>
          </div>

          <IconButton
            aria-label={t('champSelect.previousSkin')}
            disabled={!previous()}
            style={[styles.arrow, styles.previous]}
            variant="filled"
            onClick={() => {
              show(previous())
            }}
          >
            <Icon name="arrow-left" />
          </IconButton>

          <IconButton
            aria-label={t('champSelect.nextSkin')}
            disabled={!next()}
            style={[styles.arrow, styles.next]}
            variant="filled"
            onClick={() => {
              show(next())
            }}
          >
            <Icon name="arrow-right" />
          </IconButton>
        </div>

        <p aria-live="polite" {...attrs(text.body3, styles.caption, Boolean(unownedViewed()) && styles.captionShown)}>
          <Show when={unownedViewed()}>
            {(unowned) => {
              return t('champSelect.skinNotOwned', { name: unowned().name })
            }}
          </Show>
        </p>

        <Show when={viewed() && (viewed()?.chromas.length ?? 0) > 0 ? viewed() : undefined}>
          {(skin) => {
            return <ChromaPicker skin={skin()} value={props.value} onPick={props.onPick} />
          }}
        </Show>
      </div>
    </Show>
  )
}

const styles = create({
  // Over the row's middle
  arrow: {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
  },
  // Its line stays when empty, so nothing moves when a skin not owned comes into view
  caption: {
    color: color.textSecondary,
    margin: 0,
    marginBlockStart: 8,
    minHeight: '1lh',
    opacity: 0,
    paddingInline: 24,
    textAlign: 'center',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
  },
  captionShown: {
    opacity: 1,
  },
  group: {
    display: 'flex',
    gap: SKIN_GAP,
  },
  next: {
    right: 8,
  },
  notOwned: {
    filter: 'grayscale(1)',
    opacity: 0.6,
  },
  // eslint-disable-next-line arrow-body-style -- StyleX only compiles dynamic styles written as (x) => ({ ... })
  offset: (pixels: number) => ({ transform: `translateX(${-pixels}px)` }),
  previous: {
    left: 8,
  },
  // Edge to edge across the panel's 24px sides; the chromas take what is left under it
  root: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    marginInline: -24,
    minHeight: 0,
  },
  stage: {
    flexShrink: 0,
    position: 'relative',
  },
  // Starts at the middle; the offset slides the picked skin's center onto it
  track: {
    marginInlineStart: '50%',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '250ms' },
    transitionProperty: 'transform',
    transitionTimingFunction: 'ease-out',
    width: 'max-content',
  },
  // Room for the picked tile's ring; vertical drags still scroll the panel
  viewport: {
    overflow: 'hidden',
    paddingBlock: 6,
    touchAction: 'pan-y',
  },
})
