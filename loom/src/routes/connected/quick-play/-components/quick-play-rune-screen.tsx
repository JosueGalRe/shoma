import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { useChampions, useRunes } from '@/core/http/ddragon'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { readKeystone, readQuickPlayKeystone } from '@/core/lcu/parsers/lobby'
import { createLcuQueryOptions, perksPagesDescriptor } from '@/core/lcu/queries'
import { useNavigationStore } from '@/core/navigation'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { RunePageEditor } from '@/features/champ-select/components/rune-page-editor'
import { RuneRecommender } from '@/features/champ-select/components/rune-recommender'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { PerkPageChangedError } from '@/features/lobby/hooks/use-quick-play-slots'
import { findSlotPerkPage, hasPerkPage } from '@/features/lobby/utils/quick-play-slots'
import { useTranslation } from '@/i18n'
import { getChampionName, getPerkName } from '@/lib/asset-resolver'

import { QuickPlayScreen } from './quick-play-screen'

import type { QuickPlayPickerProps } from './quick-play-screen-types'
import type { PerkPage } from '@/core/lcu/parsers/perks'

const CURRENT = 'current'

type RuneSheet = 'editor' | 'recommender'

// Figma "Select Runes": the option takes one of the player's rune pages. Runes that match none of them (the client's
// Pick for the champion and position) stay first, named as the client names them. Beside the picked page, the
// Client's rune recommender and, for a page the player owns, its editor
export function QuickPlayRuneScreen(props: QuickPlayPickerProps) {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const transport = useSharedLCUTransport()
  const pagesQuery = useQuery(() => {
    return createLcuQueryOptions(perksPagesDescriptor, transport())
  })
  const championsQuery = useChampions()
  const runesQuery = useRunes()

  const champions = createMemo(() => {
    return readQueryData(championsQuery) ?? []
  })
  const runes = createMemo(() => {
    return readQueryData(runesQuery) ?? []
  })
  const slot = createMemo(() => {
    return props.quickPlay.slots[props.option]
  })
  const pages = createMemo(() => {
    return readQueryData(pagesQuery) ?? []
  })
  const currentPage = createMemo(() => {
    return findSlotPerkPage(slot()?.perks ?? '', pages())
  })
  const keystoneId = createMemo(() => {
    return readQuickPlayKeystone(slot()?.perks ?? '')
  })

  const readDraft = () => {
    return props.quickPlay.draft
  }

  // As it was when picked; none for the option's own runes. Resets when the draft changes without remounting the sheet
  const [picked, setPicked] = createSignal<PerkPage | undefined>(() => {
    readDraft()

    return undefined
  })
  // Kept after closing, so the sheet that slides away keeps its content
  const [sheet, setSheet] = createSignal<RuneSheet>('recommender')
  const [isSheetOpen, setIsSheetOpen] = createSignal<boolean>(() => {
    readDraft()

    return false
  })
  // As its editor opened on it, so what the PC changes meanwhile isn't overwritten
  const [edited, setEdited] = createSignal<PerkPage>()

  // A page changed or deleted since it was picked leaves nothing marked, to pick again
  const isPickLost = createMemo(() => {
    const currentPicked = picked()

    return (
      props.quickPlay.error instanceof PerkPageChangedError ||
      (currentPicked !== undefined && !hasPerkPage(pages(), currentPicked))
    )
  })
  const markedPage = createMemo(() => {
    return isPickLost() ? undefined : (picked() ?? currentPage())
  })
  const value = createMemo(() => {
    return isPickLost() ? '' : String(markedPage()?.id ?? CURRENT)
  })
  const editorPage = createMemo(() => {
    return edited() ?? markedPage()
  })
  const hasPick = createMemo(() => {
    const marked = markedPage()

    return marked ? readKeystone(marked.selectedPerkIds) !== null : value() === CURRENT && keystoneId() !== null
  })

  useLcuObserverSync(perksPagesDescriptor, transport)

  function goToLobby() {
    navigation.goBack({ screen: 'lobby' })
  }

  function handlePick(next: string) {
    const page = pages().find(({ id }) => {
      return String(id) === next
    })

    props.quickPlay.clearError()
    setPicked(page === currentPage() ? undefined : page)
  }

  function openSheet(next: RuneSheet) {
    props.quickPlay.clearError()
    setSheet(next)
    setIsSheetOpen(true)
  }

  function closeSheet() {
    setIsSheetOpen(false)
  }

  // Only the player closes it so: what it was saving stops there
  function handleOpenChange(isOpen: boolean) {
    if (!isOpen) {
      props.quickPlay.leave()
    }

    setIsSheetOpen(isOpen)
  }

  // The row's actions show only on the picked one; the others keep their room hidden, so picking moves nothing
  function renderRow(rowValue: () => string, label: () => string, page?: () => PerkPage) {
    const isPicked = () => {
      return rowValue() === value()
    }

    return (
      <div {...attrs(styles.row)}>
        <Radio label={label()} style={styles.radio} value={rowValue()} />

        <div inert={!isPicked()} {...attrs(styles.actions, !isPicked() && styles.hidden)}>
          <IconButton
            aria-label={t('lobby.quickPlay.recommender')}
            variant="filled"
            onClick={() => {
              openSheet('recommender')
            }}
          >
            <Icon name="rune" />
          </IconButton>

          <Show when={page?.().isEditable ? page() : undefined}>
            {(editablePage) => {
              return (
                <IconButton
                  aria-label={t('lobby.quickPlay.editPage', { name: editablePage().name })}
                  variant="filled"
                  onClick={() => {
                    setEdited(editablePage())
                    openSheet('editor')
                  }}
                >
                  <Icon name="edit" />
                </IconButton>
              )
            }}
          </Show>
        </div>
      </div>
    )
  }

  return (
    <QuickPlayScreen
      confirmDisabled={!hasPick() || props.quickPlay.isPending}
      hasError={props.quickPlay.error !== null}
      title={t('lobby.quickPlay.selectRunes')}
      onConfirm={() => {
        const currentPicked = picked()

        if (!currentPicked || currentPicked.id === currentPage()?.id) {
          goToLobby()

          return
        }

        props.quickPlay.setPerks(props.option, currentPicked, goToLobby)
      }}
    >
      <Show when={pagesQuery.isSuccess && pages().length === 0 && keystoneId() === null}>
        <p {...attrs(text.body3, styles.empty)}>{t('lobby.quickPlay.noRunePages')}</p>
      </Show>

      <ScrollArea contentStyle={styles.content} style={styles.scroll}>
        <RadioGroup aria-label={t('lobby.quickPlay.rune')} style={styles.list} value={value()} onValueChange={handlePick}>
          <Show when={!currentPage() && keystoneId() !== null}>
            {renderRow(
              () => {
                return CURRENT
              },
              () => {
                const keystone = keystoneId()

                return `${getChampionName(slot()?.championId ?? 0, champions()) ?? ''} - ${
                  keystone === null ? '' : (getPerkName(keystone, runes()) ?? '')
                }`
              },
            )}
          </Show>

          <For each={pages()}>
            {(page) => {
              return renderRow(
                () => {
                  return String(page.id)
                },
                () => {
                  return page.name
                },
                () => {
                  return page
                },
              )
            }}
          </For>
        </RadioGroup>
      </ScrollArea>

      <Show when={editorPage()}>
        {(pageToEdit) => {
          return (
            <RunePageEditor
              hasError={props.quickPlay.error !== null}
              isSaving={props.quickPlay.isPending}
              open={isSheetOpen() && sheet() === 'editor'}
              page={pageToEdit()}
              onOpenChange={handleOpenChange}
              onSave={(editedRunes) => {
                props.quickPlay.setEditedPage(props.option, pageToEdit(), {
                  // The list says so, to pick again or only put the page on the option
                  onLost: closeSheet,
                  onPageSaved: setPicked,
                  onSaved: closeSheet,
                  runes: editedRunes,
                })
              }}
            />
          )
        }}
      </Show>

      <RuneRecommender
        championId={slot()?.championId ?? 0}
        error={props.quickPlay.error ? t('lobby.quickPlay.saveFailed') : undefined}
        isApplying={props.quickPlay.isPending}
        // Summoner's Rift, whatever the queue, as the client asks here
        mapId={11}
        open={isSheetOpen() && sheet() === 'recommender'}
        position={slot()?.positionPreference ?? ''}
        onApply={(page) => {
          props.quickPlay.setRecommendedPage(props.option, page, () => {
            setIsSheetOpen(false)
            setPicked(undefined)
          })
        }}
        onOpenChange={handleOpenChange}
      />
    </QuickPlayScreen>
  )
}

const styles = create({
  // Figma: the recommender and editor buttons, 8 apart
  actions: {
    display: 'flex',
    flexShrink: 0,
    gap: 8,
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
  },
  // The scroll cuts what's past its edge, and the focus rings reach it: it's that much larger, with the rows where they were
  content: {
    paddingBlock: 4,
    paddingInline: 24,
  },
  empty: {
    color: color.textSecondary,
    margin: 0,
  },
  hidden: {
    opacity: 0,
  },
  // Figma: 32 between 32px pages; rows here are 40 tall for the buttons, so 24 keeps the same rhythm
  list: {
    gap: 24,
  },
  radio: {
    flexGrow: 1,
    minWidth: 0,
  },
  row: {
    alignItems: 'center',
    display: 'flex',
    gap: 12,
    minHeight: 40,
  },
  scroll: {
    flexGrow: 1,
    marginBlock: -4,
    marginInline: -24,
  },
})
