import { useState } from 'react'
import type { ReactNode } from 'react'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { useChampions, useRunes } from '@/core/http/ddragon'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { readKeystone, readQuickPlayKeystone } from '@/core/lcu/parsers/lobby'
import { createLcuQueryOptions, perksPagesDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { RunePageEditor } from '@/features/champ-select/components/rune-page-editor'
import { RuneRecommender } from '@/features/champ-select/components/rune-recommender'
import { PerkPageChangedError } from '@/features/lobby/hooks/use-quick-play-slots'
import { findSlotPerkPage, hasPerkPage } from '@/features/lobby/utils/quick-play-slots'
import { getChampionName, getPerkName } from '@/lib/asset-resolver'

import { QuickPlayScreen } from './quick-play-screen'

import type { QuickPlayPickerProps } from './quick-play-screen-types'
import type { PerkPage } from '@/core/lcu/parsers/perks'

const CURRENT = 'current'

type RuneSheet = 'editor' | 'recommender'

// Figma "Select Runes": the option takes one of the player's rune pages. Runes that match none of them (the client's
// Pick for the champion and position) stay first, named as the client names them. Beside the picked page, the
// Client's rune recommender and, for a page the player owns, its editor
export function QuickPlayRuneScreen({ option, quickPlay }: QuickPlayPickerProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const transport = useSharedLCUTransport()
  const pagesQuery = useQuery(createLcuQueryOptions(perksPagesDescriptor, transport))
  const champions = useChampions().data ?? []
  const runes = useRunes().data ?? []
  const slot = quickPlay.slots[option]
  const pages = pagesQuery.data ?? []
  const currentPage = findSlotPerkPage(slot?.perks ?? '', pages)
  const keystoneId = readQuickPlayKeystone(slot?.perks ?? '')
  // As it was when picked; none for the option's own runes
  const [picked, setPicked] = useState<PerkPage>()
  // Kept after closing, so the sheet that slides away keeps its content
  const [sheet, setSheet] = useState<RuneSheet>('recommender')
  const [isSheetOpen, setIsSheetOpen] = useState(false)
  // As its editor opened on it, so what the PC changes meanwhile isn't overwritten
  const [edited, setEdited] = useState<PerkPage>()
  const [draft, setDraft] = useState(quickPlay.draft)
  // A page changed or deleted since it was picked leaves nothing marked, to pick again
  const isPickLost = quickPlay.error instanceof PerkPageChangedError || (picked !== undefined && !hasPerkPage(pages, picked))
  const markedPage = isPickLost ? undefined : (picked ?? currentPage)
  const value = isPickLost ? '' : String(markedPage?.id ?? CURRENT)
  const editorPage = edited ?? markedPage
  const hasPick = markedPage ? readKeystone(markedPage.selectedPerkIds) !== null : value === CURRENT && keystoneId !== null

  useLcuObserverSync(perksPagesDescriptor, transport)

  // Not by its key, so the sheet slides away
  if (draft !== quickPlay.draft) {
    setDraft(quickPlay.draft)
    setPicked(undefined)
    setIsSheetOpen(false)
  }

  function goToLobby() {
    void navigate({ to: '/connected/lobby' })
  }

  function handlePick(next: string) {
    const page = pages.find(({ id }) => {
      return String(id) === next
    })

    quickPlay.clearError()
    setPicked(page === currentPage ? undefined : page)
  }

  function openSheet(next: RuneSheet) {
    quickPlay.clearError()
    setSheet(next)
    setIsSheetOpen(true)
  }

  function closeSheet() {
    setIsSheetOpen(false)
  }

  // Only the player closes it so: what it was saving stops there
  function handleOpenChange(isOpen: boolean) {
    if (!isOpen) {
      quickPlay.leave()
    }

    setIsSheetOpen(isOpen)
  }

  // The row's actions show only on the picked one; the others keep their room hidden, so picking moves nothing
  function renderRow(rowValue: string, label: string, page?: PerkPage): ReactNode {
    const isPicked = rowValue === value

    return (
      <div key={rowValue} {...props(styles.row)}>
        <Radio label={label} style={styles.radio} value={rowValue} />

        <div inert={!isPicked} {...props(styles.actions, !isPicked && styles.hidden)}>
          <IconButton
            aria-label={t('lobby.quickPlay.recommender')}
            variant="filled"
            onClick={() => {
              openSheet('recommender')
            }}
          >
            <Icon name="rune" />
          </IconButton>

          {page?.isEditable ? (
            <IconButton
              aria-label={t('lobby.quickPlay.editPage', { name: page.name })}
              variant="filled"
              onClick={() => {
                setEdited(page)
                openSheet('editor')
              }}
            >
              <Icon name="edit" />
            </IconButton>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <QuickPlayScreen
      confirmDisabled={!hasPick || quickPlay.isPending}
      hasError={quickPlay.error !== null}
      title={t('lobby.quickPlay.selectRunes')}
      onConfirm={() => {
        if (!picked || picked.id === currentPage?.id) {
          goToLobby()

          return
        }

        quickPlay.setPerks(option, picked, goToLobby)
      }}
    >
      {pagesQuery.isSuccess && pages.length === 0 && keystoneId === null ? (
        <p {...props(text.body3, styles.empty)}>{t('lobby.quickPlay.noRunePages')}</p>
      ) : null}

      <ScrollArea contentStyle={styles.content} style={styles.scroll}>
        <RadioGroup aria-label={t('lobby.quickPlay.rune')} style={styles.list} value={value} onValueChange={handlePick}>
          {!currentPage && keystoneId !== null
            ? renderRow(
                CURRENT,
                `${getChampionName(slot?.championId ?? 0, champions) ?? ''} - ${getPerkName(keystoneId, runes) ?? ''}`,
              )
            : null}

          {pages.map((page) => {
            return renderRow(String(page.id), page.name, page)
          })}
        </RadioGroup>
      </ScrollArea>

      {editorPage ? (
        <RunePageEditor
          hasError={quickPlay.error !== null}
          isSaving={quickPlay.isPending}
          open={isSheetOpen && sheet === 'editor'}
          page={editorPage}
          onOpenChange={handleOpenChange}
          onSave={(editedRunes) => {
            quickPlay.setEditedPage(option, editorPage, {
              // The list says so, to pick again or only put the page on the option
              onLost: closeSheet,
              onPageSaved: setPicked,
              onSaved: closeSheet,
              runes: editedRunes,
            })
          }}
        />
      ) : null}

      <RuneRecommender
        championId={slot?.championId ?? 0}
        error={quickPlay.error ? t('lobby.quickPlay.saveFailed') : undefined}
        isApplying={quickPlay.isPending}
        // Summoner's Rift, whatever the queue, as the client asks here
        mapId={11}
        open={isSheetOpen && sheet === 'recommender'}
        position={slot?.positionPreference ?? ''}
        onApply={(page) => {
          quickPlay.setRecommendedPage(option, page, () => {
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
