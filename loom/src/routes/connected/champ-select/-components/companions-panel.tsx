import { useState } from 'react'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Loader } from '@shoma/ui/loader'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { create, props } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import {
  companionInventoryDescriptor,
  companionLastAcquiredDescriptor,
  companionRarityTagsDescriptor,
  createLcuQueryOptions,
} from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { type CompanionDecision, findCompanionLevel, NO_COMPANION_CONTENT_ID } from '@/features/champ-select/account-save'
import { CompanionSheet } from '@/features/champ-select/components/companion-sheet'
import { SaveConfirmModal } from '@/features/champ-select/components/save-confirm-modal'
import { SortSheet } from '@/features/champ-select/components/sort-sheet'
import {
  type CompanionSort,
  hasAcquiredDates,
  type OwnedCompanion,
  readOwnedCompanions,
  searchCompanions,
  sortCompanions,
} from '@/features/champ-select/cosmetic-utils'
import { useOpenIn } from '@/features/champ-select/hooks/use-champ-select-context'
import { focusSectionTab, useReturnFocus } from '@/features/champ-select/hooks/use-return-focus'
import { canChangeLoadout } from '@/features/champ-select/loadout-access'

import { ChampSelectAction } from './champ-select-action'
import { readSaveNote } from './save-note'

import type { CompanionsPanelProps } from './champ-select-screen-types'

const NONE = '0'
// An event is newer than what was asked for before it
const inventoryUpdates = { ...companionInventoryDescriptor, supersedesReads: true }

// Figma "Tacticians" (343:28111, 345:28907): the player's own companions by family, each at its highest level the queue
// Takes; its info has the others. Other modes share the one picked, which CONFIRM says before it's saved
export function CompanionsPanel({ actionSlot, contextId, editor }: CompanionsPanelProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const toast = useToast()
  const hasLastAcquired = useQuery(createLcuQueryOptions(companionLastAcquiredDescriptor, transport)).data === true
  const hasRarityTags = useQuery(createLcuQueryOptions(companionRarityTagsDescriptor, transport)).data === true
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<CompanionSort>('default')
  const [isSortOpen, setIsSortOpen] = useState(false)
  const [infoId, setInfoId] = useState<number | null>(null)
  // Null suspends an open sheet until this context's inventory tells us which levels are still available.
  const [isInfoOpen, setIsInfoOpen] = useState<boolean | null>(false)
  const [decision, setDecision] = useState<CompanionDecision | null>(null)
  const [isDeciding, setIsDeciding] = useOpenIn(contextId)
  const sorted = useReturnFocus()
  const informed = useReturnFocus()
  const decided = useReturnFocus()
  const { disabledIds, inventory, isModeClear, isOpen, isSaving, selectedId } = editor
  const owned = inventory ? readOwnedCompanions(inventory.groups, inventory.defaultItemId) : []
  const info = owned
    .flatMap(({ companions }) => {
      return companions
    })
    .find(({ companion }) => {
      return companion.itemId === infoId
    })
  const canSortByDate = hasLastAcquired && hasAcquiredDates(owned)
  const groups = searchCompanions(sortCompanions(owned, canSortByDate ? sort : 'default', hasRarityTags), search)
  // There's nothing to do then but ask again what the queue takes
  const isBlocked = disabledIds === null && !editor.isLoading
  const canSave = editor.isChanged && editor.isKnown && isModeClear && isOpen && !isSaving && disabledIds !== null
  const note = readSaveNote({ ...editor, isBlocked })

  useLcuObserverSync(inventoryUpdates, transport)

  if (isInfoOpen && !info) {
    setIsInfoOpen(inventory ? false : null)
  } else if (isInfoOpen === null && inventory && !editor.isLoading) {
    const allowed = info?.levels.some(({ contentId }) => {
      return disabledIds && !disabledIds.has(contentId)
    })

    setIsInfoOpen(Boolean(allowed) && isModeClear && isOpen && !editor.hasError)
  }

  if (!inventory && (search || sort !== 'default' || isSortOpen || decision)) {
    setSearch('')
    setSort('default')
    setIsSortOpen(false)
    setDecision(null)
  }

  // What can't be saved anymore isn't asked about, nor is it once it can be again
  if (isDeciding && !canSave) {
    setIsDeciding(false)
  }

  function readName(itemId: number) {
    const level = inventory ? findCompanionLevel(inventory, itemId) : undefined

    if (itemId === 0) {
      return t('champSelect.companions.none')
    }

    return level ? t('champSelect.companions.nameLevel', { level: level.level, name: level.name }) : `#${itemId}`
  }

  function renderCompanion(owner: OwnedCompanion) {
    const { companion, levels } = owner
    const allowed = levels.filter(({ contentId }) => {
      return !disabledIds?.has(contentId)
    })
    const shown =
      levels.find(({ itemId }) => {
        return itemId === selectedId
      }) ??
      allowed.at(-1) ??
      companion

    return (
      <Tile
        key={companion.itemId}
        disabled={isSaving || allowed.length === 0}
        image={shown.loadoutsIcon ? communityDragonGameDataUrl(shown.loadoutsIcon) : ''}
        infoLabel={t('champSelect.companions.about', { name: shown.name })}
        label={shown.name}
        loading="lazy"
        style={styles.tile}
        value={String(shown.itemId)}
        onInfoClick={({ currentTarget }) => {
          informed.keepOpener(currentTarget)
          setInfoId(companion.itemId)
          setIsInfoOpen(true)
        }}
      />
    )
  }

  return (
    <div key={inventory ? contextId : 'pending'} {...props(styles.root)}>
      <div {...props(styles.searchRow)}>
        <TextField
          aria-label={t('champSelect.companions.search')}
          autoComplete="off"
          clearLabel={t('lobby.quickPlay.clearSearch')}
          enterKeyHint="search"
          placeholder={t('lobby.quickPlay.searchSheet')}
          style={styles.search}
          value={search}
          onValueChange={setSearch}
        />

        <IconButton
          aria-label={t('lobby.quickPlay.sortBy')}
          disabled={!canSortByDate}
          onClick={({ currentTarget }) => {
            sorted.keepOpener(currentTarget)
            setIsSortOpen(true)
          }}
        >
          <Icon name="sort" />
        </IconButton>
      </div>

      <ScrollArea contentStyle={styles.content} style={styles.scroll}>
        {inventory ? (
          <>
            <RadioGroup
              aria-label={t('champSelect.companions.title')}
              disabled={isSaving}
              value={selectedId === 0 ? NONE : ''}
              onValueChange={() => {
                editor.pick(0)
              }}
            >
              <Radio
                disabled={disabledIds?.has(NO_COMPANION_CONTENT_ID)}
                label={t('champSelect.companions.none')}
                value={NONE}
              />
            </RadioGroup>

            <p role="status" {...props(text.body3, styles.empty)}>
              {groups.length === 0
                ? t(owned.length === 0 ? 'champSelect.companions.noneOwned' : 'champSelect.companions.noMatch')
                : null}
            </p>

            {groups.map((group) => {
              return (
                <section key={group.id} aria-label={group.name} {...props(styles.group)}>
                  <h2 {...props(text.heading2, styles.subtitle)}>{group.name}</h2>

                  <TileGroup
                    aria-label={group.name}
                    style={styles.grid}
                    value={selectedId === null ? [] : [String(selectedId)]}
                    onValueChange={(values) => {
                      const picked = values.find((value) => {
                        return value !== String(selectedId)
                      })

                      // Tapping the picked one again keeps it
                      if (picked !== undefined) {
                        editor.pick(Number(picked))
                      }
                    }}
                  >
                    {group.companions.map(renderCompanion)}
                  </TileGroup>
                </section>
              )
            })}
          </>
        ) : (
          <div {...props(styles.pending)}>
            {editor.hasError && !editor.isLoading ? (
              <>
                <p role="alert" {...props(text.body2, styles.subtitle)}>
                  {t('champSelect.companions.error')}
                </p>

                <Button
                  variant="secondary"
                  onClick={() => {
                    editor.readAgain()
                  }}
                >
                  {t('common.retry')}
                </Button>
              </>
            ) : (
              <Loader aria-label={t('common.loading')} />
            )}
          </div>
        )}
      </ScrollArea>

      <SortSheet
        finalFocus={sorted.finalFocus}
        open={isSortOpen}
        sort={sort}
        sorts={[
          { label: t('champSelect.companions.sorts.default'), value: 'default' },
          { label: t('champSelect.companions.sorts.acquired'), value: 'acquired' },
        ]}
        onApply={setSort}
        onOpenChange={setIsSortOpen}
      />

      <CompanionSheet
        companion={info ?? null}
        disabledIds={disabledIds}
        finalFocus={informed.finalFocus}
        open={isInfoOpen ?? false}
        value={selectedId}
        onOpenChange={setIsInfoOpen}
        onPick={(itemId) => {
          // Not from one on its way out, which may be of another account
          if (isInfoOpen) {
            editor.pick(itemId)
          }
        }}
      />

      <SaveConfirmModal
        changes={
          decision
            ? [
                {
                  from: readName(decision.from),
                  id: 'companion',
                  label: t('champSelect.companions.title'),
                  to: readName(decision.to),
                },
              ]
            : []
        }
        description={t('champSelect.companions.accountNote')}
        finalFocus={decided.finalFocus}
        isAllowed={canChangeLoadout}
        open={isDeciding && canSave}
        onConfirm={() => {
          // CONFIRM stays disabled once it's saved
          decided.keepOpener(null)

          if (!decision) {
            return
          }

          void editor.save(decision).then((outcome) => {
            if (outcome === 'saved') {
              toast.add({ title: t('champSelect.companions.saved'), type: 'success' })
            }
          })
        }}
        onOpenChange={setIsDeciding}
      />

      <ChampSelectAction
        disabled={isBlocked ? editor.isLoading : !canSave}
        label={t(isBlocked ? 'common.retry' : 'createLobby.confirm')}
        note={note ? { isError: note.isError, text: t(note.key) } : undefined}
        secondary={{
          disabled: !editor.isChanged || isSaving,
          label: t('common.cancel'),
          // Which disables it
          onClick: () => {
            editor.discard()
            focusSectionTab()
          },
        }}
        slot={actionSlot}
        onClick={(button) => {
          if (isBlocked) {
            editor.readAgain()

            return
          }

          const next = editor.decide()

          if (next) {
            setDecision(next)
            decided.keepOpener(button)
            setIsDeciding(true)
          }
        }}
      />
    </div>
  )
}

const styles = create({
  // Room for the picked tile's ring and the info badges, which reach past them
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
    padding: 16,
  },
  empty: {
    color: color.textSecondary,
    display: { ':empty': 'none', default: 'block' },
    margin: 0,
  },
  // As the wards': 80px tiles four to a row, each badge off the next one's ring
  grid: {
    columnGap: { '@media (max-width: 411px)': 16, default: 12 },
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 80px))',
    justifyContent: 'space-between',
    rowGap: 16,
  },
  group: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  pending: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 32,
    minHeight: 0,
    paddingBlock: 16,
    paddingInline: 24,
  },
  scroll: {
    flexGrow: 1,
    margin: -16,
  },
  search: {
    flexGrow: 1,
    minWidth: 0,
  },
  searchRow: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: 8,
  },
  subtitle: {
    color: color.text,
    margin: 0,
  },
  tile: {
    aspectRatio: '1',
    height: 'auto',
    width: '100%',
  },
})
