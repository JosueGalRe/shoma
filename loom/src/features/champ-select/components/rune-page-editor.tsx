import { For, Show } from '@solidjs/web'
import { createMemo, createSignal, flush } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { RoundTile } from '@shoma/ui/round-tile'
import { text } from '@shoma/ui/text'
import { TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { createLcuQueryOptions, perksDescriptor, perkStylesDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { RuneId } from '@/core/types/branded'
import {
  getPrimaryRows,
  getSecondaryRows,
  getShardRows,
  isRunePageDraftComplete,
  pickPrimaryPerk,
  pickSecondaryPerk,
  pickShard,
  type RunePageDraft,
  setPrimaryStyle,
  setSubStyle,
  toRunePageDraft,
  toSelectedPerkIds,
} from '@/features/lobby/utils/rune-page-draft'
import { useTranslation } from '@/i18n'

import { readQueryData } from '../query-utils'

import { InfoSheet } from './info-sheet'
import { toPlainText } from './picker-utils'
import { RunePathIcon } from './rune-path-icon'
import { RUNE_PATHS } from './rune-paths'
import { RuneShardIcon } from './rune-shard-icon'

import type { RunePageEditorProps } from './picker-types'
import type { Perk, PerkStyle } from '@/core/lcu/parsers/perks'
import type { StyleXStyles } from '@stylexjs/stylex'

interface RuneRowProps {
  isShard?: boolean
  onInfo: (perk: Perk | undefined) => void
  onPick: (perkId: number) => void
  perks: ReadonlyMap<number, Perk>
  picked: number
  row: readonly number[]
  style: StyleXStyles
}

// One tile group per row: a row holds one pick, and shard rows share perks
function RuneRow(props: RuneRowProps) {
  const { t } = useTranslation()

  return (
    <TileGroup
      aria-label={props.row
        .map((perkId) => {
          return props.perks.get(perkId)?.name
        })
        .join(', ')}
      style={props.style}
      value={props.picked > 0 ? [String(props.picked)] : []}
      onValueChange={(values) => {
        const perkId = Number(values[0])

        // Tapping the picked rune again keeps it
        if (perkId > 0) {
          props.onPick(perkId)
        }
      }}
    >
      <For each={props.row}>
        {(perkId) => {
          const perk = () => {
            return props.perks.get(perkId)
          }
          const iconUrl = () => {
            const current = perk()

            return current ? communityDragonGameDataUrl(current.iconPath) : ''
          }

          return (
            <RoundTile
              image={props.isShard ? <RuneShardIcon iconUrl={iconUrl()} perkId={perkId} /> : iconUrl()}
              infoLabel={t('lobby.quickPlay.aboutRune', { name: perk()?.name ?? '' })}
              label={perk()?.name ?? String(perkId)}
              size="small"
              value={String(perkId)}
              onInfoClick={() => {
                props.onInfo(perk())
              }}
            />
          )
        }}
      </For>
    </TileGroup>
  )
}

function RunePathTile(props: { row: 'primary' | 'secondary'; style: PerkStyle }) {
  return (
    <RoundTile
      image={<RunePathIcon iconUrl={communityDragonGameDataUrl(props.style.iconPath)} styleId={props.style.id} />}
      label={props.style.name}
      size="medium"
      style={[styles.path, styles.pathTransition(`rune-path-${props.row}-${props.style.id}`)]}
      value={String(props.style.id)}
    />
  )
}

// Figma "Editor" (201:11328): the page's two paths and their rows, then the shards. CONFIRM saves the page, as the
// Client's editor does from Swift Play, and the caller puts it on the option
export function RunePageEditor(props: RunePageEditorProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const perkStylesQuery = useQuery(() => {
    return createLcuQueryOptions(perkStylesDescriptor, transport())
  })
  const perksQuery = useQuery(() => {
    return createLcuQueryOptions(perksDescriptor, transport())
  })
  const perkStyles = createMemo(() => {
    return (readQueryData(perkStylesQuery) ?? []).toSorted((a, b) => {
      return a.id - b.id
    })
  })
  const perks = createMemo(() => {
    return readQueryData(perksQuery) ?? new Map<number, Perk>()
  })
  const pageKey = createMemo(() => {
    return JSON.stringify([props.page.id, props.page.primaryStyleId, props.page.subStyleId, props.page.selectedPerkIds])
  })
  // Each opening starts from the page; resetting on close would change the picks while the sheet slides away.
  // Nor do picks made on other runes than the page has by now take those back.
  const [editedState, setEditedState] = createSignal<{ key: string; value: RunePageDraft | undefined }>((prev) => {
    const currentKey = pageKey()
    const isOpen = props.open

    if (!prev || prev.key !== currentKey || isOpen) {
      return { key: currentKey, value: undefined }
    }

    return prev
  })
  const [info, setInfo] = createSignal<Perk | undefined>(undefined)
  const [isInfoOpen, setIsInfoOpen] = createSignal(false)

  function setEdited(next: RunePageDraft) {
    setEditedState({ key: pageKey(), value: next })
  }

  const draft = createMemo(() => {
    return editedState().value ?? toRunePageDraft(props.page, perkStyles())
  })
  const primaryStyle = createMemo(() => {
    return findStyle(perkStyles(), draft().primaryStyleId)
  })
  const subStyle = createMemo(() => {
    return findStyle(perkStyles(), draft().subStyleId)
  })
  const primaryRows = createMemo(() => {
    return getPrimaryRows(primaryStyle())
  })
  const secondaryRows = createMemo(() => {
    return getSecondaryRows(subStyle())
  })
  const shardRows = createMemo(() => {
    return getShardRows(primaryStyle())
  })
  const subStyles = createMemo(() => {
    const currentDraft = draft()
    const currentPrimary = primaryStyle()

    return perkStyles().filter(({ id }) => {
      return id !== currentDraft.primaryStyleId && currentPrimary?.allowedSubStyles.includes(id)
    })
  })
  const orderedPrimaryPaths = createMemo(() => {
    return putPickedFirst(perkStyles(), draft().primaryStyleId)
  })
  const orderedSubPaths = createMemo(() => {
    return putPickedFirst(subStyles(), draft().subStyleId)
  })

  function openInfo(perk: Perk | undefined) {
    setInfo(perk)
    setIsInfoOpen(true)
  }

  function handleConfirm() {
    const currentDraft = draft()

    props.onSave({
      primaryStyleId: RuneId(currentDraft.primaryStyleId),
      selectedPerkIds: toSelectedPerkIds(currentDraft, secondaryRows()).map(RuneId),
      subStyleId: RuneId(currentDraft.subStyleId),
    })
  }

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      footer={
        <div {...attrs(styles.footer)}>
          <Show when={props.hasError}>
            <p role="alert" {...attrs(text.body4, styles.error)}>
              {t('lobby.quickPlay.saveFailed')}
            </p>
          </Show>

          <Button
            disabled={props.isSaving || (!props.onRetry && !isRunePageDraftComplete(draft()))}
            onClick={() => {
              if (props.onRetry) {
                props.onRetry()
              } else {
                handleConfirm()
              }
            }}
          >
            {t(props.onRetry ? 'common.retry' : 'createLobby.confirm')}
          </Button>
        </div>
      }
      open={props.open}
      title={t('lobby.quickPlay.editor')}
      onOpenChange={props.onOpenChange}
    >
      <div {...attrs(styles.content)}>
        <h3 {...attrs(text.heading2, styles.heading)}>{t('lobby.quickPlay.selectPath', { number: 'I' })}</h3>

        <TileGroup
          aria-label={t('lobby.quickPlay.primaryPath')}
          style={styles.paths}
          value={[String(draft().primaryStyleId)]}
          onValueChange={(values) => {
            const styleId = Number(values[0])

            if (styleId > 0) {
              const currentKey = pageKey()
              const next = setPrimaryStyle(draft(), styleId, perkStyles())

              slidePaths(() => {
                setEditedState({ key: currentKey, value: next })
              })
            }
          }}
        >
          <For each={orderedPrimaryPaths()}>
            {(style) => {
              return <RunePathTile row="primary" style={style} />
            }}
          </For>
        </TileGroup>

        <div {...attrs(styles.tree, readPathColor(draft().primaryStyleId))}>
          <For each={primaryRows()}>
            {(row, index) => {
              return (
                <RuneRow
                  perks={perks()}
                  picked={draft().primary[index()] ?? 0}
                  row={row}
                  style={styles.row}
                  onInfo={openInfo}
                  onPick={(perkId) => {
                    setEdited(pickPrimaryPerk(draft(), index(), perkId))
                  }}
                />
              )
            }}
          </For>
        </div>

        <h3 {...attrs(text.heading2, styles.heading)}>{t('lobby.quickPlay.selectPath', { number: 'II' })}</h3>

        <TileGroup
          aria-label={t('lobby.quickPlay.secondaryPath')}
          style={styles.paths}
          value={[String(draft().subStyleId)]}
          onValueChange={(values) => {
            const styleId = Number(values[0])

            if (styleId > 0) {
              const currentKey = pageKey()
              const next = setSubStyle(draft(), styleId)

              slidePaths(() => {
                setEditedState({ key: currentKey, value: next })
              })
            }
          }}
        >
          <For each={orderedSubPaths()}>
            {(style) => {
              return <RunePathTile row="secondary" style={style} />
            }}
          </For>
        </TileGroup>

        <div {...attrs(styles.tree, readPathColor(draft().subStyleId))}>
          <For each={secondaryRows()}>
            {(row) => {
              const picked = () => {
                return (
                  draft().secondary.find((perkId) => {
                    return row.includes(perkId)
                  }) ?? 0
                )
              }

              return (
                <RuneRow
                  perks={perks()}
                  picked={picked()}
                  row={row}
                  style={styles.row}
                  onInfo={openInfo}
                  onPick={(perkId) => {
                    setEdited(pickSecondaryPerk(draft(), secondaryRows(), perkId))
                  }}
                />
              )
            }}
          </For>
        </div>

        <h3 {...attrs(text.heading2, styles.heading)}>{t('lobby.quickPlay.selectShards')}</h3>

        <div {...attrs(styles.tree, styles.shardTree)}>
          <For each={shardRows()}>
            {(row, index) => {
              return (
                <RuneRow
                  isShard
                  perks={perks()}
                  picked={draft().shards[index()] ?? 0}
                  row={row}
                  style={[styles.row, styles.shardRow]}
                  onInfo={openInfo}
                  onPick={(perkId) => {
                    setEdited(pickShard(draft(), index(), perkId))
                  }}
                />
              )
            }}
          </For>
        </div>
      </div>

      <InfoSheet
        body={toPlainText(info()?.longDesc ?? '')}
        open={isInfoOpen()}
        title={info()?.name ?? ''}
        onOpenChange={setIsInfoOpen}
      />
    </BottomSheet>
  )
}

// The picked path leads its row with the line down hanging from it, as the Figma draws it and the client hangs its tree
// From the picked path's emblem; the rest keep their order
function putPickedFirst(paths: readonly PerkStyle[], pickedId: number): PerkStyle[] {
  return paths.toSorted((a, b) => {
    return Number(b.id === pickedId) - Number(a.id === pickedId)
  })
}

// Picking a path slides the tiles to their new places (each has its own view-transition-name) while the rows cross-fade;
// Without the API, or with reduced motion, they move at once
function slidePaths(update: () => void) {
  if (typeof document.startViewTransition !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update()

    return
  }

  document.startViewTransition(() => {
    update()
    flush()
  })
}

function findStyle(perkStyles: readonly PerkStyle[], styleId: number): PerkStyle | undefined {
  return perkStyles.find(({ id }) => {
    return id === styleId
  })
}

// Figma's sizes at 412px wide, shrunk so five paths and four keystones still fit at 375
const PATH_SIZE = 'clamp(48px, 21.6vw - 25px, 64px)'

// Figma: the path's line runs down the tree, and each row's runs right from it, both fading to the sheet. Figma draws them
// Shimmer; as in the client they take their path's color, and the shards keep shimmer
const pathColorVar = `var(--path-color, ${color.accent})`
const lineColor = `color-mix(in srgb, ${pathColorVar} 40%, transparent)`

function readPathColor(styleId: number) {
  const pathHex = RUNE_PATHS[styleId]?.color

  return pathHex === undefined ? null : styles.pathColor(pathHex)
}

const styles = create({
  // Figma "Body": 32 above and below, 16 between its parts. The sheet's body already pads 10
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingBlock: 22,
  },
  error: {
    color: color.danger,
    margin: 0,
    textAlign: 'center',
  },
  footer: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  heading: {
    color: color.text,
    margin: 0,
  },
  path: {
    height: PATH_SIZE,
    width: PATH_SIZE,
  },
  // eslint-disable-next-line arrow-body-style -- StyleX only compiles dynamic styles written as (x) => ({ ... })
  pathColor: (pathHex: string) => ({ '--path-color': pathHex }),
  // eslint-disable-next-line arrow-body-style -- StyleX only compiles dynamic styles written as (x) => ({ ... })
  pathTransition: (name: string) => ({ viewTransitionName: name }),
  // Figma: 64px paths, 8 apart, 7 in from the body's edge
  paths: {
    flexWrap: 'nowrap',
    gap: 8,
    paddingInline: 7,
  },
  // Figma: 48px runes, 76 apart, from 75 in; the line along the row starts at 42 and fades by the edge
  row: {
    '::before': {
      backgroundImage: `linear-gradient(90deg, ${lineColor}, color-mix(in srgb, ${pathColorVar} 15%, transparent) 64%, transparent)`,
      content: '""',
      height: 4,
      insetInlineEnd: 6,
      insetInlineStart: 42,
      position: 'absolute',
      top: 22,
    },
    flexWrap: 'nowrap',
    gap: 'clamp(16px, 27vw - 83px, 28px)',
    paddingInlineStart: 75,
    position: 'relative',
  },
  // Figma: three shards 102 apart, from 87 in
  shardRow: {
    gap: 'clamp(40px, 24vw - 45px, 54px)',
    paddingInlineStart: 87,
  },
  // The shards' line starts at the first row's middle, not under a path
  shardTree: {
    '::before': {
      top: 22,
    },
  },
  // Figma: rows 64 apart; the line down hangs from the picked path, first in its row, 38 in
  tree: {
    '::before': {
      backgroundImage: `linear-gradient(180deg, ${pathColorVar}, ${lineColor} 64%, transparent)`,
      bottom: -16,
      content: '""',
      insetInlineStart: 38,
      position: 'absolute',
      top: -10,
      width: 4,
    },
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    position: 'relative',
  },
})
