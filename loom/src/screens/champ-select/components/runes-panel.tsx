import { For, Show } from '@solidjs/web'
import { createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'
import {
  type FetchStatus,
  type QueryClient,
  type QueryStatus,
  useIsMutating,
  useMutationState,
  useQueryClient,
} from '@tanstack/solid-query'

import {
  currentPerkPageWritesKey,
  findFailedPerkPageUses,
  perkPageWritesKey,
  useSavePerkPage,
  useSetCurrentPerkPage,
} from '@/core/lcu/lcu-mutations'
import {
  champSelectSessionDescriptor,
  createLcuQueryOptions,
  perksCurrentPageDescriptor,
  perksPagesDescriptor,
  readLcuNow,
  writablePerksPagesDescriptor,
} from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { RuneId, SpellId } from '@/core/types/branded'
import { RunePageEditor } from '@/features/champ-select/components/rune-page-editor'
import { RuneRecommender } from '@/features/champ-select/components/rune-recommender'
import { readQueryData } from '@/features/champ-select/query-utils'
import { isRunePhaseLocked, type LiveRuneTarget } from '@/features/champ-select/rune-target'
import { useTranslation } from '@/i18n'

import { ChampSelectAction } from './champ-select-action'

import type { ChampSelectPanelProps } from './champ-select-screen-types'
import type { PerkPage, RecommendedPage } from '@/core/lcu/parsers/perks'
import type { ChampSelectSession } from '@/features/champ-select/champ-select-actions'

type RuneSheet = { readonly editorPageId: string } | 'recommender' | 'lost' | undefined

function isSessionLocked(queryClient: QueryClient) {
  return isRunePhaseLocked(queryClient.getQueryData<ChampSelectSession | null>(champSelectSessionDescriptor.queryKey))
}

// The pages, and which is in use, stay shown while they're asked for again, and when that fails, but only as the client's
// Last word do they open an editor, get saved or become the current one
function isLastWord({ fetchStatus, status }: { fetchStatus: FetchStatus; status: QueryStatus }): boolean {
  return status === 'success' && fetchStatus === 'idle'
}

function readPageId(page: unknown): string {
  return typeof page === 'object' && page !== null && 'id' in page ? String(page.id) : ''
}

function hasPage(pages: readonly PerkPage[] | null | undefined, pageId: number): boolean {
  return (
    pages?.some(({ id }) => {
      return id === pageId
    }) ?? false
  )
}

// Figma "Select Runes": the player's rune pages; CONFIRM makes the picked one the page for the game. An editable page
// Has the client's recommender, which writes its runes over the page, and the editor beside it
export function RunesPanel(props: ChampSelectPanelProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const toast = useToast()
  const pagesQuery = useQuery(() => {
    return createLcuQueryOptions(writablePerksPagesDescriptor, transport())
  })
  const currentQuery = useQuery(() => {
    return createLcuQueryOptions(perksCurrentPageDescriptor, transport())
  })
  const reads = [pagesQuery, currentQuery]
  const queryClient = useQueryClient()
  let write: (() => boolean) | undefined
  let applying: AbortController | undefined
  let isMounted = true
  let sheetEpoch = 0

  function isWanted() {
    return write?.() === true && !isSessionLocked(queryClient)
  }

  const setCurrentPage = useSetCurrentPerkPage({ isWanted })
  const savePage = useSavePerkPage({ isWanted })
  // The editor's own, to forget as it closes
  const setSavedPage = useSetCurrentPerkPage({ isWanted })
  // The recommender's, whose spells don't wait for the list
  const saveRecommended = useSavePerkPage({ isWanted, skipsReads: true })
  const setRecommended = useSetCurrentPerkPage({ isWanted, skipsReads: true })
  // Also what a closed sheet, or this panel before another tab, left on its way
  const writingCount = useIsMutating(() => {
    return { mutationKey: perkPageWritesKey }
  })
  const settingCurrentCount = useIsMutating(() => {
    return { mutationKey: currentPerkPageWritesKey }
  })
  // Each until its page is read back
  const savingIds = useMutationState(() => {
    return {
      filters: { exact: true, mutationKey: perkPageWritesKey, status: 'pending' },
      select: ({ state }) => {
        return readPageId(state.variables)
      },
    }
  })

  const [isApplying, setIsApplying] = createSignal(false)

  const pages = createMemo(() => {
    return readQueryData(pagesQuery) ?? []
  })
  const currentId = createMemo(() => {
    return String(readQueryData(currentQuery)?.id ?? '')
  })
  const [sheet, setSheet] = createSignal<RuneSheet>((previous) => {
    const available = pages()

    if (typeof previous !== 'object') {
      return previous
    }

    const editable = available.some((page) => {
      return String(page.id) === previous.editorPageId && page.isEditable
    })

    return editable ? previous : 'lost'
  })

  // Keep the override while its sheet is open and until the client confirms the page in use.
  function pendingPick(pageId: string | undefined) {
    const open = sheet()

    return (open === undefined || open === 'lost') && isLastWord(currentQuery) && pageId === currentId() ? undefined : pageId
  }

  const [picked, setPicked] = createSignal<string | undefined>((previous) => {
    return pendingPick(previous)
  })
  const value = createMemo(() => {
    return picked() ?? currentId()
  })
  const pickedPage = createMemo(() => {
    const currentValue = value()

    return pages().find((page) => {
      return String(page.id) === currentValue
    })
  })
  const canWrite = createMemo(() => {
    return reads.every(isLastWord) && !savingIds().includes(value())
  })
  const isReading = createMemo(() => {
    return reads.some((read) => {
      return read.fetchStatus !== 'idle'
    })
  })
  const hasFailedRead = createMemo(() => {
    return reads.some((read) => {
      return read.isError
    })
  })
  // Asked for again after failing. With nothing read yet, the query no longer says it failed
  const isTryingAgain = createMemo(() => {
    return (
      isReading() &&
      reads.some((read) => {
        return read.isError || (read.dataUpdatedAt === 0 && read.errorUpdateCount > 0)
      })
    )
  })
  // So the editor of a page that's gone, or no longer editable, slides away
  const editorPage = createMemo<PerkPage | undefined>((prev) => {
    return pickedPage() ?? prev
  })

  function showError() {
    toast.add({ title: t('errors.generic'), type: 'error' })
  }

  function beginWrite() {
    write = props.champSelect.beginRuneWrite()

    if (!isWanted()) {
      showError()

      return false
    }

    return true
  }

  onCleanup(() => {
    isMounted = false
    sheetEpoch += 1

    applying?.abort(
      untrack(() => {
        return props.champSelect.runeTarget.suppressesRunes
      })
        ? 'suppressed'
        : 'unmount',
    )
  })

  createEffect(
    () => {
      return sheet() === 'lost'
    },
    (lost) => {
      if (lost) {
        untrack(showError)
      }
    },
  )

  // What has left stays sent; nothing else follows it, nor touches what the player does next
  function leaveSheet() {
    sheetEpoch += 1
    applying?.abort()
    savePage.reset()
    setSavedPage.reset()
  }

  function handleOpenChange(isOpen: boolean) {
    if (!isOpen) {
      leaveSheet()
      setSheet(undefined)
    }
  }

  // Saved, but not in use: that's tried again from the list, without saving it twice
  function handleUnused() {
    showError()
    setSheet(undefined)
  }

  async function saveEdited(page: PerkPage) {
    // Two taps may come before the button is disabled
    if (queryClient.isMutating({ mutationKey: perkPageWritesKey }) > 0 || !beginWrite()) {
      return
    }

    const epoch = sheetEpoch

    try {
      await savePage.mutate(page)
    } catch {
      return
    }

    if (epoch !== sheetEpoch) {
      return
    }

    // The save asks for the pages again
    const told = queryClient.getQueryState<PerkPage[] | null>(writablePerksPagesDescriptor.queryKey)
    const current = queryClient.getQueryState<{ id: number } | null>(perksCurrentPageDescriptor.queryKey)

    if (!isWanted() || !told || !isLastWord(told) || !current || !isLastWord(current)) {
      handleUnused()

      return
    }

    // Deleted from the PC, which its editor closes and says
    if (!hasPage(told.data, page.id)) {
      return
    }

    try {
      await setSavedPage.mutate({ gameId: props.champSelect.runeTarget.gameId, pageId: page.id })
    } catch {
      if (epoch === sheetEpoch) {
        handleUnused()
      }

      return
    }

    if (epoch === sheetEpoch) {
      setSheet(undefined)
      setPicked(undefined)
    }
  }

  async function makeCurrent(pageId: number) {
    // Two taps may come before the button is disabled
    if (queryClient.isMutating({ mutationKey: currentPerkPageWritesKey }) > 0 || !beginWrite()) {
      return
    }

    try {
      await setCurrentPage.mutate({ gameId: props.champSelect.runeTarget.gameId, pageId })
    } catch {
      if (isMounted) {
        showError()
      }

      return
    }

    if (!isMounted) {
      return
    }

    // Unless another one was picked meanwhile
    setPicked((now) => {
      return now === String(pageId) ? undefined : now
    })
  }

  function readAgain() {
    for (const read of reads) {
      if (read.isError) {
        void read.refetch({ cancelRefetch: false })
      }
    }
  }

  function openSheet(next: 'editor' | 'recommender') {
    const pageId = value()

    leaveSheet()
    setSheet(next === 'editor' ? { editorPageId: pageId } : 'recommender')
    // The sheet is for this page, even if the PC makes another the current one meanwhile
    setPicked(pageId)
  }

  // Asked through the query, so the list and Picks have the same word, and nothing read before it comes after
  async function readCurrentId() {
    const currentOptions = createLcuQueryOptions(perksCurrentPageDescriptor, transport())

    await queryClient.cancelQueries({ queryKey: currentOptions.queryKey })

    const current = await queryClient.fetchQuery({ ...currentOptions, networkMode: 'always', retry: false, staleTime: 0 })

    return current?.id
  }

  async function writeRecommended(
    recommended: RecommendedPage,
    live: LiveRuneTarget,
    { setIsUsed, signal }: { setIsUsed: (isUsed: boolean) => void; signal: AbortSignal },
  ) {
    const currentRuneTarget = props.champSelect.runeTarget
    const currentValue = value()
    const use = { gameId: currentRuneTarget.gameId, pageId: Number(currentValue) }
    // One that failed may have gone through: only the client can tell, before anything is sent again
    const failedUses = findFailedPerkPageUses(queryClient, use)
    const isUnsure = failedUses.length > 0
    const start = queryClient.getQueryState<{ id: number } | null>(perksCurrentPageDescriptor.queryKey)
    // The page this goes over: another one told meanwhile was made current from the PC, and the player hasn't seen it
    let knownId = isUnsure || start?.isInvalidated ? undefined : start?.data?.id
    let knownReads = start?.dataUpdateCount ?? 0

    // The last good answer on the page in use since, if any, whoever asked for it
    function readToldId() {
      const told = queryClient.getQueryState<{ id: number } | null>(perksCurrentPageDescriptor.queryKey)

      return told && told.dataUpdateCount > knownReads ? told.data?.id : undefined
    }

    // Right before anything is sent. The player chose the page for this champion in this game: anything else by now and
    // The client keeps what it has
    async function assertSameTarget() {
      signal.throwIfAborted()
      await live.refreshSession()
      signal.throwIfAborted()

      if (!isWanted() || !live.isStill(currentRuneTarget)) {
        throw new Error('Champ select moved on from what the page is for')
      }

      const toldId = readToldId()

      knownId ??= toldId

      if (toldId !== undefined && toldId !== use.pageId && toldId !== knownId) {
        setIsUsed(false)

        throw new Error('Another page was made the current one meanwhile')
      }
    }

    const [currentPages, firstId] = await Promise.all([
      readLcuNow(perksPagesDescriptor, transport()),
      isUnsure ? readCurrentId() : undefined,
      live.refreshMap(),
    ])
    const page = currentPages?.find(({ id, isEditable }) => {
      return String(id) === currentValue && isEditable
    })

    if (!page) {
      throw new Error('The page can no longer be written')
    }

    knownId = firstId ?? knownId
    await assertSameTarget()

    await saveRecommended.mutate({
      ...page,
      primaryStyleId: RuneId(recommended.primaryStyleId),
      selectedPerkIds: recommended.perkIds.map(RuneId),
      subStyleId: RuneId(recommended.subStyleId),
    })

    await assertSameTarget()

    if (isUnsure) {
      // Taken late, or another one made current from the PC, while this one was being saved
      const latestId = await readCurrentId()

      if (latestId !== page.id && latestId !== knownId) {
        throw new Error('Another page was made the current one meanwhile')
      }

      knownId = latestId
      await assertSameTarget()
    }

    if (readToldId() === page.id) {
      for (const failedUse of failedUses) {
        queryClient.getMutationCache().remove(failedUse)
      }
    } else {
      await setRecommended.mutate(use)
      // What was told before it no longer counts
      knownReads = queryClient.getQueryState(perksCurrentPageDescriptor.queryKey)?.dataUpdateCount ?? 0
    }

    knownId = page.id
    signal.throwIfAborted()
    setIsUsed(true)

    const [spell1, spell2] = recommended.spellIds

    // The client's recommender sets the spells it suggests along with the page
    if (spell1 && spell2) {
      await assertSameTarget()

      const spells = { spell1Id: SpellId(spell1), spell2Id: SpellId(spell2) }

      if (!isWanted() || !(await props.champSelect.changeSelection(spells, isWanted))) {
        throw new Error('The client did not take the spells')
      }
    }
  }

  async function applyRecommended(recommended: RecommendedPage) {
    // Two taps may come before the button is disabled
    if (applying || queryClient.isMutating({ mutationKey: perkPageWritesKey }) > 0 || isSessionLocked(queryClient)) {
      return
    }

    // The recommender asks for the session itself before writing, so a new attempt can prove the lock has ended.
    write = props.champSelect.beginRuneWrite()

    const live = props.champSelect.watchRuneTarget()
    const attempt = new AbortController()
    const { signal } = attempt
    let isUsed = false

    applying = attempt

    setIsApplying(true)

    try {
      await writeRecommended(recommended, live, {
        setIsUsed: (next) => {
          isUsed = next
        },
        signal,
      })
    } catch {
      if (!signal.aborted || signal.reason === 'suppressed') {
        showError()
      }
    } finally {
      live.stop()
      applying = undefined
      setIsApplying(false)
    }

    // With its page in use there's nothing to try again, even without its spells
    if (isUsed && !signal.aborted) {
      setSheet(undefined)
    }
  }

  return (
    <Show when={!props.champSelect.runeTarget.suppressesRunes}>
      <div {...attrs(styles.root)}>
        <h2 {...attrs(text.heading2, styles.subtitle)}>{t('champSelect.selectRunes')}</h2>

        <ScrollArea contentStyle={styles.content} style={styles.scroll}>
          <RadioGroup
            aria-label={t('champSelect.runes')}
            style={styles.list}
            value={value()}
            onValueChange={(pageId) => {
              setPicked(pendingPick(pageId))
            }}
          >
            <For each={pages()}>
              {(page) => {
                const isPicked = () => {
                  return String(page.id) === value()
                }
                const isHidden = () => {
                  return !isPicked() || !page.isEditable
                }

                return (
                  <div {...attrs(styles.row)}>
                    <Radio label={page.name} style={styles.radio} value={String(page.id)} />

                    {/* The actions show only on the picked page; the others keep their room hidden, so picking moves nothing */}
                    <div inert={isHidden()} {...attrs(styles.actions, isHidden() && styles.hidden)}>
                      <IconButton
                        aria-label={t('lobby.quickPlay.recommender')}
                        disabled={props.champSelect.runeTarget.championId === 0}
                        variant="filled"
                        onClick={() => {
                          openSheet('recommender')
                        }}
                      >
                        <Icon name="rune" />
                      </IconButton>

                      <IconButton
                        aria-label={t('lobby.quickPlay.editPage', { name: page.name })}
                        disabled={!canWrite()}
                        variant="filled"
                        onClick={() => {
                          openSheet('editor')
                        }}
                      >
                        <Icon name="edit" />
                      </IconButton>
                    </div>
                  </div>
                )
              }}
            </For>
          </RadioGroup>

          <Show when={hasFailedRead() && !isReading()}>
            <p role="alert" {...attrs(text.body3, styles.error)}>
              {t('errors.generic')}
            </p>
          </Show>

          {/* In the error's place. Always there, so screen readers hear what comes into it */}
          <div role="status">
            <Show when={isTryingAgain()}>
              <p {...attrs(text.body3, styles.error, styles.loading)}>{t('common.loading')}</p>
            </Show>
          </div>
        </ScrollArea>

        <Show when={editorPage()}>
          {(currentEditorPage) => {
            return (
              <RunePageEditor
                hasError={savePage.isError}
                isSaving={writingCount() > 0 || isApplying() || isReading()}
                open={typeof sheet() === 'object'}
                page={currentEditorPage()}
                onOpenChange={handleOpenChange}
                onRetry={hasFailedRead() ? readAgain : undefined}
                onSave={(runes) => {
                  void saveEdited({ ...currentEditorPage(), ...runes })
                }}
              />
            )
          }}
        </Show>

        <RuneRecommender
          championId={props.champSelect.runeTarget.championId}
          isApplying={writingCount() > 0 || isApplying()}
          mapId={props.champSelect.runeTarget.mapId}
          open={sheet() === 'recommender'}
          position={props.champSelect.runeTarget.position}
          onApply={(page) => {
            void applyRecommended(page)
          }}
          onOpenChange={handleOpenChange}
        />

        <ChampSelectAction
          disabled={
            isReading() ||
            settingCurrentCount() > 0 ||
            (!hasFailedRead() && (!pickedPage() || !canWrite() || value() === currentId()))
          }
          label={t(hasFailedRead() || isTryingAgain() ? 'common.retry' : 'createLobby.confirm')}
          slot={props.actionSlot}
          onClick={() => {
            if (hasFailedRead()) {
              readAgain()
            } else {
              const current = pickedPage()

              if (current) {
                void makeCurrent(current.id)
              }
            }
          }}
        />
      </div>
    </Show>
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
  error: {
    color: color.danger,
    marginBlockEnd: 0,
    marginBlockStart: 24,
    textAlign: 'center',
  },
  hidden: {
    opacity: 0,
  },
  // Figma: 32 between 32px pages; rows here are 40 tall for the buttons, so 24 keeps the same rhythm
  list: {
    gap: 24,
  },
  loading: {
    color: color.textSecondary,
  },
  radio: {
    flexGrow: 1,
    minWidth: 0,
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
  subtitle: {
    color: color.text,
    flexShrink: 0,
    margin: 0,
  },
})
