import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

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
import { attrs, create } from '@stylexjs/stylex'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import {
  companionInventoryDescriptor,
  companionLastAcquiredDescriptor,
  companionRarityTagsDescriptor,
  createLcuQueryOptions,
} from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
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
import { focusSectionTab, useReturnFocus } from '@/features/champ-select/hooks/use-return-focus'
import { canChangeLoadout } from '@/features/champ-select/loadout-access'
import { readQueryData } from '@/features/champ-select/query-utils'
import { useTranslation } from '@/i18n'

import { ChampSelectAction } from './champ-select-action'
import { readSaveNote } from './save-note'

import type { CompanionsPanelProps } from './champ-select-screen-types'

const NONE = '0'
// An event is newer than what was asked for before it
const inventoryUpdates = { ...companionInventoryDescriptor, supersedesReads: true }

interface CompanionTileProps {
  disabledIds: ReadonlySet<string> | null
  isSaving: boolean
  onInfo: (companionId: number, opener: HTMLElement) => void
  owner: OwnedCompanion
  selectedId: number | null
}

function CompanionTile(props: CompanionTileProps) {
  const { t } = useTranslation()
  const allowed = createMemo(() => {
    return props.owner.levels.filter(({ contentId }) => {
      return !props.disabledIds?.has(contentId)
    })
  })
  const shown = createMemo(() => {
    return (
      props.owner.levels.find(({ itemId }) => {
        return itemId === props.selectedId
      }) ??
      allowed().at(-1) ??
      props.owner.companion
    )
  })

  return (
    <Tile
      disabled={props.isSaving || allowed().length === 0}
      image={shown().loadoutsIcon ? communityDragonGameDataUrl(shown().loadoutsIcon) : ''}
      infoLabel={t('champSelect.companions.about', { name: shown().name })}
      label={shown().name}
      loading="lazy"
      style={styles.tile}
      value={String(shown().itemId)}
      onInfoClick={(event) => {
        if (event.currentTarget instanceof HTMLElement) {
          props.onInfo(props.owner.companion.itemId, event.currentTarget)
        }
      }}
    />
  )
}

// Figma "Tacticians" (343:28111, 345:28907): the player's own companions by family, each at its highest level the queue
// Takes; its info has the others. Other modes share the one picked, which CONFIRM says before it's saved
export function CompanionsPanel(props: CompanionsPanelProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const toast = useToast()
  const lastAcquiredQuery = useQuery(() => {
    return createLcuQueryOptions(companionLastAcquiredDescriptor, transport())
  })
  const rarityTagsQuery = useQuery(() => {
    return createLcuQueryOptions(companionRarityTagsDescriptor, transport())
  })
  const hasLastAcquired = () => {
    return readQueryData(lastAcquiredQuery) === true
  }
  const hasRarityTags = () => {
    return readQueryData(rarityTagsQuery) === true
  }

  const [search, setSearch] = createSignal<string>((prev) => {
    return props.editor.inventory ? (prev ?? '') : ''
  })
  const [sort, setSort] = createSignal<CompanionSort>((prev) => {
    return props.editor.inventory ? (prev ?? 'default') : 'default'
  })
  const [isSortOpen, setIsSortOpen] = createSignal<boolean>((prev) => {
    return props.editor.inventory ? (prev ?? false) : false
  })
  const [infoId, setInfoId] = createSignal<number | null>(null)
  const [decision, setDecision] = createSignal<CompanionDecision | null>((prev) => {
    return props.editor.inventory ? (prev ?? null) : null
  })
  const sorted = useReturnFocus()
  const informed = useReturnFocus()
  const decided = useReturnFocus()

  const owned = createMemo(() => {
    const currentInventory = props.editor.inventory

    return currentInventory ? readOwnedCompanions(currentInventory.groups, currentInventory.defaultItemId) : []
  })
  const info = createMemo(() => {
    const currentInfoId = infoId()

    return owned()
      .flatMap(({ companions }) => {
        return companions
      })
      .find(({ companion }) => {
        return companion.itemId === currentInfoId
      })
  })
  const canSortByDate = createMemo(() => {
    return hasLastAcquired() && hasAcquiredDates(owned())
  })
  const groups = createMemo(() => {
    return searchCompanions(sortCompanions(owned(), canSortByDate() ? sort() : 'default', hasRarityTags()), search())
  })
  // There's nothing to do then but ask again what the queue takes
  const isBlocked = () => {
    return props.editor.disabledIds === null && !props.editor.isLoading
  }
  const canSave = createMemo(() => {
    return (
      props.editor.isChanged &&
      props.editor.isKnown &&
      props.editor.isModeClear &&
      props.editor.isOpen &&
      !props.editor.isSaving &&
      props.editor.disabledIds !== null
    )
  })
  const note = createMemo(() => {
    return readSaveNote({
      isBlocked: isBlocked(),
      isKnown: props.editor.isKnown,
      isModeClear: props.editor.isModeClear,
      isOpen: props.editor.isOpen,
      isSaving: props.editor.isSaving,
      problem: props.editor.problem,
    })
  })

  // Null suspends an open sheet until this context's inventory tells us which levels are still available.
  const [isInfoOpen, setIsInfoOpen] = createSignal<boolean | null>((prev: boolean | null = false) => {
    const currentInventory = props.editor.inventory
    const currentInfo = info()

    if (prev && !currentInfo) {
      return currentInventory ? false : null
    }

    if (prev === null && currentInventory && !props.editor.isLoading) {
      const allowed = currentInfo?.levels.some(({ contentId }) => {
        return props.editor.disabledIds && !props.editor.disabledIds.has(contentId)
      })

      return Boolean(allowed) && props.editor.isModeClear && props.editor.isOpen && !props.editor.hasError
    }

    return prev
  })

  // What can't be saved anymore isn't asked about, nor is it once it can be again
  const [isDecidingState, setIsDecidingState] = createSignal<{ contextId: number; open: boolean }>((prev) => {
    const currentContextId = props.contextId
    const allowed = canSave()

    if (!prev || prev.contextId !== currentContextId || !allowed) {
      return { contextId: currentContextId, open: false }
    }

    return prev
  })
  const isDeciding = () => {
    return isDecidingState().open
  }

  function setIsDeciding(open: boolean) {
    setIsDecidingState({ contextId: props.contextId, open })
  }

  useLcuObserverSync(inventoryUpdates, transport)

  function readName(itemId: number) {
    const currentInventory = props.editor.inventory
    const level = currentInventory ? findCompanionLevel(currentInventory, itemId) : undefined

    if (itemId === 0) {
      return t('champSelect.companions.none')
    }

    return level ? t('champSelect.companions.nameLevel', { level: level.level, name: level.name }) : `#${itemId}`
  }

  return (
    <Show keyed when={props.editor.inventory ? `ctx-${props.contextId}` : 'pending'}>
      <div {...attrs(styles.root)}>
        <div {...attrs(styles.searchRow)}>
          <TextField
            aria-label={t('champSelect.companions.search')}
            autocomplete="off"
            clearLabel={t('lobby.quickPlay.clearSearch')}
            enterkeyhint="search"
            placeholder={t('lobby.quickPlay.searchSheet')}
            style={styles.search}
            value={search()}
            onValueChange={setSearch}
          />

          <IconButton
            aria-label={t('lobby.quickPlay.sortBy')}
            disabled={!canSortByDate()}
            onClick={(event: MouseEvent) => {
              if (event.currentTarget instanceof HTMLElement) {
                sorted.keepOpener(event.currentTarget)
              }

              setIsSortOpen(true)
            }}
          >
            <Icon name="sort" />
          </IconButton>
        </div>

        <ScrollArea contentStyle={styles.content} style={styles.scroll}>
          <Show
            when={props.editor.inventory}
            fallback={
              <div {...attrs(styles.pending)}>
                <Show
                  when={props.editor.hasError && !props.editor.isLoading}
                  fallback={<Loader aria-label={t('common.loading')} />}
                >
                  <p role="alert" {...attrs(text.body2, styles.subtitle)}>
                    {t('champSelect.companions.error')}
                  </p>

                  <Button
                    variant="secondary"
                    onClick={() => {
                      props.editor.readAgain()
                    }}
                  >
                    {t('common.retry')}
                  </Button>
                </Show>
              </div>
            }
          >
            <RadioGroup
              aria-label={t('champSelect.companions.title')}
              disabled={props.editor.isSaving}
              value={props.editor.selectedId === 0 ? NONE : ''}
              onValueChange={() => {
                props.editor.pick(0)
              }}
            >
              <Radio
                disabled={props.editor.disabledIds?.has(NO_COMPANION_CONTENT_ID)}
                label={t('champSelect.companions.none')}
                value={NONE}
              />
            </RadioGroup>

            <p role="status" {...attrs(text.body3, styles.empty)}>
              <Show when={groups().length === 0}>
                {t(owned().length === 0 ? 'champSelect.companions.noneOwned' : 'champSelect.companions.noMatch')}
              </Show>
            </p>

            <For each={groups()}>
              {(group) => {
                return (
                  <section aria-label={group.name} {...attrs(styles.group)}>
                    <h2 {...attrs(text.heading2, styles.subtitle)}>{group.name}</h2>

                    <TileGroup
                      aria-label={group.name}
                      style={styles.grid}
                      value={props.editor.selectedId === null ? [] : [String(props.editor.selectedId)]}
                      onValueChange={(values) => {
                        const currentSelected = props.editor.selectedId
                        const picked = values.find((value) => {
                          return value !== String(currentSelected)
                        })

                        // Tapping the picked one again keeps it
                        if (picked !== undefined) {
                          props.editor.pick(Number(picked))
                        }
                      }}
                    >
                      <For each={group.companions}>
                        {(owner) => {
                          return (
                            <CompanionTile
                              disabledIds={props.editor.disabledIds}
                              isSaving={props.editor.isSaving}
                              owner={owner}
                              selectedId={props.editor.selectedId}
                              onInfo={(companionId, opener) => {
                                informed.keepOpener(opener)
                                setInfoId(companionId)
                                setIsInfoOpen(true)
                              }}
                            />
                          )
                        }}
                      </For>
                    </TileGroup>
                  </section>
                )
              }}
            </For>
          </Show>
        </ScrollArea>

        <SortSheet
          finalFocus={sorted.finalFocus}
          open={isSortOpen()}
          sort={sort()}
          sorts={[
            { label: t('champSelect.companions.sorts.default'), value: 'default' },
            { label: t('champSelect.companions.sorts.acquired'), value: 'acquired' },
          ]}
          onApply={setSort}
          onOpenChange={setIsSortOpen}
        />

        <CompanionSheet
          companion={info() ?? null}
          disabledIds={props.editor.disabledIds}
          finalFocus={informed.finalFocus}
          open={isInfoOpen() ?? false}
          value={props.editor.selectedId}
          onOpenChange={setIsInfoOpen}
          onPick={(itemId) => {
            // Not from one on its way out, which may be of another account
            if (isInfoOpen()) {
              props.editor.pick(itemId)
            }
          }}
        />

        <SaveConfirmModal
          changes={
            decision()
              ? [
                  {
                    from: readName(decision()?.from ?? 0),
                    id: 'companion',
                    label: t('champSelect.companions.title'),
                    to: readName(decision()?.to ?? 0),
                  },
                ]
              : []
          }
          description={t('champSelect.companions.accountNote')}
          finalFocus={decided.finalFocus}
          isAllowed={canChangeLoadout}
          open={isDeciding() && canSave()}
          onConfirm={() => {
            // CONFIRM stays disabled once it's saved
            decided.keepOpener(null)

            const currentDecision = decision()

            if (!currentDecision) {
              return
            }

            void props.editor.save(currentDecision).then((outcome) => {
              if (outcome === 'saved') {
                toast.add({ title: t('champSelect.companions.saved'), type: 'success' })
              }
            })
          }}
          onOpenChange={setIsDeciding}
        />

        <ChampSelectAction
          disabled={isBlocked() ? props.editor.isLoading : !canSave()}
          label={t(isBlocked() ? 'common.retry' : 'createLobby.confirm')}
          note={note() ? { isError: note()?.isError, text: t(note()?.key ?? '') } : undefined}
          secondary={{
            disabled: !props.editor.isChanged || props.editor.isSaving,
            label: t('common.cancel'),
            // Which disables it
            onClick: () => {
              props.editor.discard()
              focusSectionTab()
            },
          }}
          slot={props.actionSlot}
          onClick={(button) => {
            if (isBlocked()) {
              props.editor.readAgain()

              return
            }

            const next = props.editor.decide()

            if (next) {
              setDecision(next)
              decided.keepOpener(button)
              setIsDeciding(true)
            }
          }}
        />
      </div>
    </Show>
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
