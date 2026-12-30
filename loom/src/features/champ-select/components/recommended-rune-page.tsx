import { For } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { FadeImage } from '@shoma/ui/fade-image'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { resolveSpellIcon } from '@/lib/asset-resolver'

import { RunePathIcon } from './rune-path-icon'
import { RUNE_PATHS } from './rune-paths'

import type { RecommendedRunePageProps } from './picker-types'

// Figma "Recommender" page: the two paths and the spells along a line, each path's runes down from it. Shards aren't
// Drawn, as in the Figma
export function RecommendedRunePage(props: RecommendedRunePageProps) {
  const styleIds = createMemo(() => {
    return [props.page.primaryStyleId, props.page.subStyleId]
  })
  const columns = createMemo(() => {
    return [
      { perkIds: props.page.perkIds.slice(0, 4), styleId: props.page.primaryStyleId },
      { perkIds: props.page.perkIds.slice(4, 6), styleId: props.page.subStyleId },
    ]
  })

  return (
    <div {...attrs(styles.page)}>
      <div {...attrs(styles.top)}>
        <For each={styleIds()}>
          {(styleId) => {
            const style = () => {
              return props.styles.find(({ id }) => {
                return id === styleId
              })
            }

            const iconUrl = () => {
              const current = style()

              return current ? communityDragonGameDataUrl(current.iconPath) : ''
            }

            return (
              <span aria-label={style()?.name} role="img" {...attrs(styles.path)}>
                <RunePathIcon iconUrl={iconUrl()} styleId={styleId} />
              </span>
            )
          }}
        </For>

        <For each={props.page.spellIds}>
          {(spellId) => {
            const alt = () => {
              return (
                props.spells.find(({ id }) => {
                  return id === spellId
                })?.name ?? ''
              )
            }

            return <FadeImage alt={alt()} src={resolveSpellIcon(spellId, props.spells)} style={styles.spell} />
          }}
        </For>
      </div>

      <div {...attrs(styles.columns)}>
        <For each={columns()}>
          {(column) => {
            const pathStyle = () => {
              const pathHex = RUNE_PATHS[column.styleId]?.color

              return pathHex === undefined ? null : styles.pathColor(pathHex)
            }

            return (
              <div {...attrs(styles.column, pathStyle())}>
                <For each={column.perkIds}>
                  {(perkId) => {
                    const perk = () => {
                      return props.perks.get(perkId)
                    }
                    const src = () => {
                      const current = perk()

                      return current ? communityDragonGameDataUrl(current.iconPath) : ''
                    }

                    return <FadeImage alt={perk()?.name ?? ''} src={src()} style={styles.perk} />
                  }}
                </For>
              </div>
            )
          }}
        </For>
      </div>
    </div>
  )
}

// Figma's 32 between the paths and spells at 412px wide, 24 at 375 so they fit
const GAP = 'clamp(16px, 21.6vw - 57px, 32px)'

const lineColor = `color-mix(in srgb, ${color.accent} 40%, transparent)`

// Each rune column's line takes its path's color, as in the editor
const pathColorVar = `var(--path-color, ${color.accent})`

const styles = create({
  // Figma: a rune column under each path's middle, its line down from the path
  column: {
    '::before': {
      backgroundImage: `linear-gradient(180deg, ${pathColorVar}, color-mix(in srgb, ${pathColorVar} 40%, transparent) 64%, transparent)`,
      bottom: 0,
      content: '""',
      insetInlineStart: 22,
      position: 'absolute',
      top: -13,
      width: 4,
    },
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    position: 'relative',
  },
  // The paths' spacing less a rune's width keeps each column under its path
  columns: {
    display: 'flex',
    gap: `calc(${GAP} + 16px)`,
    paddingInlineStart: 8,
  },
  page: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingInlineStart: 7,
  },
  path: {
    alignItems: 'center',
    borderRadius: '50%',
    display: 'flex',
    flexShrink: 0,
    height: 64,
    justifyContent: 'center',
    position: 'relative',
    width: 64,
  },
  // eslint-disable-next-line arrow-body-style -- StyleX only compiles dynamic styles written as (x) => ({ ... })
  pathColor: (pathHex: string) => ({ '--path-color': pathHex }),
  perk: {
    backgroundColor: color.background,
    borderColor: color.accent,
    borderRadius: '50%',
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    height: 48,
    position: 'relative',
    width: 48,
  },
  spell: {
    borderColor: color.accent,
    borderStyle: 'solid',
    borderWidth: 2,
    boxSizing: 'border-box',
    height: 60,
    objectFit: 'cover',
    position: 'relative',
    width: 60,
  },
  // Figma: the paths and spells on a line that fades out to the right
  top: {
    '::before': {
      backgroundImage: `linear-gradient(90deg, ${lineColor}, color-mix(in srgb, ${color.accent} 15%, transparent) 64%, transparent)`,
      content: '""',
      height: 4,
      insetInlineEnd: 2,
      insetInlineStart: 64,
      position: 'absolute',
      top: 30,
    },
    alignItems: 'center',
    display: 'flex',
    gap: GAP,
    position: 'relative',
  },
})
