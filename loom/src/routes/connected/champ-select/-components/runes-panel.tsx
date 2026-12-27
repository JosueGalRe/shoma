import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { create, props } from '@stylexjs/stylex'
import {
  type FetchStatus,
  type QueryClient,
  type QueryStatus,
  useIsMutating,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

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
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { RuneId, SpellId } from '@/core/types/branded'
import { RunePageEditor } from '@/features/champ-select/components/rune-page-editor'
import { RuneRecommender } from '@/features/champ-select/components/rune-recommender'
import { isRunePhaseLocked, type LiveRuneTarget } from '@/features/champ-select/rune-target'

import { ChampSelectAction } from './champ-select-action'

import type { ChampSelectPanelProps } from './champ-select-screen-types'
import type { PerkPage, RecommendedPage } from '@/core/lcu/parsers/perks'
import type { ChampSelectSession } from '@/features/champ-select/champ-select-actions'

type RuneSheet = 'editor' | 'recommender'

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
export function RunesPanel({ actionSlot, champSelect }: ChampSelectPanelProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const toast = useToast()
  const pagesOptions = createLcuQueryOptions(writablePerksPagesDescriptor, transport)
  const pagesQuery = useQuery(pagesOptions)
  const pages = pagesQuery.data ?? []
  const currentOptions = createLcuQueryOptions(perksCurrentPageDescriptor, transport)
  const currentQuery = useQuery(currentOptions)
  const reads = [pagesQuery, currentQuery]
  const queryClient = useQueryClient()
  const write = useRef<() => boolean>(undefined)

  function isWanted() {
    return write.current?.() === true && !isSessionLocked(queryClient)
  }

  const setCurrentPage = useSetCurrentPerkPage({ isWanted })
  const savePage = useSavePerkPage({ isWanted })
  // The editor's own, to forget as it closes
  const setSavedPage = useSetCurrentPerkPage({ isWanted })
  // The recommender's, whose spells don't wait for the list
  const saveRecommended = useSavePerkPage({ isWanted, skipsReads: true })
  const setRecommended = useSetCurrentPerkPage({ isWanted, skipsReads: true })
  // Also what a closed sheet, or this panel before another tab, left on its way
  const isWriting = useIsMutating({ mutationKey: perkPageWritesKey }) > 0
  const isSettingCurrent = useIsMutating({ mutationKey: currentPerkPageWritesKey }) > 0
  // Each until its page is read back
  const savingIds = useMutationState({
    filters: { exact: true, mutationKey: perkPageWritesKey, status: 'pending' },
    select: ({ state }) => {
      return readPageId(state.variables)
    },
  })
  const applying = useRef<AbortController>(undefined)
  const [picked, setPicked] = useState<string>()
  // Kept after closing, so the sheet that slides away keeps its content
  const [sheet, setSheet] = useState<RuneSheet>('recommender')
  const [isSheetOpen, setIsSheetOpen] = useState(false)
  const [isApplying, setIsApplying] = useState(false)
  const currentId = String(currentQuery.data?.id ?? '')
  const value = picked ?? currentId
  const pickedPage = pages.find((page) => {
    return String(page.id) === value
  })
  const canWrite = reads.every(isLastWord) && !savingIds.includes(value)
  const isReading = reads.some(({ fetchStatus }) => {
    return fetchStatus !== 'idle'
  })
  const hasFailedRead = reads.some(({ isError }) => {
    return isError
  })
  // Asked for again after failing. With nothing read yet, the query no longer says it failed
  const isTryingAgain =
    isReading &&
    reads.some(({ data, errorUpdateCount, isError }) => {
      return isError || (data === undefined && errorUpdateCount > 0)
    })
  // So the editor of a page that's gone, or no longer editable, slides away
  const [editorPage, setEditorPage] = useState(pickedPage)
  const isEditorOpen = isSheetOpen && sheet === 'editor'
  const [lostPage, setLostPage] = useState<PerkPage>()
  const { runeTarget } = champSelect

  if (pickedPage && pickedPage !== editorPage) {
    setEditorPage(pickedPage)
  }

  if (isEditorOpen && !pickedPage?.isEditable) {
    setIsSheetOpen(false)
    setLostPage(editorPage)
  }

  // Kept until it's read back as the one in use, and while its sheet is open
  if (picked !== undefined && picked === currentId && !isSheetOpen && isLastWord(currentQuery)) {
    setPicked(undefined)
  }

  function showError() {
    toast.add({ title: t('errors.generic'), type: 'error' })
  }

  function beginWrite() {
    write.current = champSelect.beginRuneWrite()

    if (!isWanted()) {
      showError()

      return false
    }

    return true
  }

  useEffect(() => {
    return () => {
      applying.current?.abort()
    }
  }, [])

  // What has left stays sent; nothing else follows it, nor touches what the player does next
  function leaveSheet() {
    applying.current?.abort()
    savePage.reset()
    setSavedPage.reset()
  }

  function handleOpenChange(isOpen: boolean) {
    if (!isOpen) {
      leaveSheet()
    }

    setIsSheetOpen(isOpen)
  }

  // Saved, but not in use: that's tried again from the list, without saving it twice
  function handleUnused() {
    showError()
    setIsSheetOpen(false)
  }

  const showPageLost = useEffectEvent(showError)

  useEffect(() => {
    if (lostPage) {
      showPageLost()
    }
  }, [lostPage])

  function saveEdited(page: PerkPage) {
    // Two taps may come before the button is disabled
    if (queryClient.isMutating({ mutationKey: perkPageWritesKey }) > 0 || !beginWrite()) {
      return
    }

    savePage.mutate(page, {
      onSuccess: () => {
        // The save asks for the pages again
        const told = queryClient.getQueryState(pagesOptions.queryKey)
        const current = queryClient.getQueryState(currentOptions.queryKey)

        if (!isWanted() || !told || !isLastWord(told) || !current || !isLastWord(current)) {
          handleUnused()

          return
        }

        // Deleted from the PC, which its editor closes and says
        if (!hasPage(told.data, page.id)) {
          return
        }

        setSavedPage.mutate(
          { gameId: runeTarget.gameId, pageId: page.id },
          {
            onError: handleUnused,
            onSuccess: () => {
              setIsSheetOpen(false)
              setPicked(undefined)
            },
          },
        )
      },
    })
  }

  function makeCurrent(pageId: number) {
    // Two taps may come before the button is disabled
    if (queryClient.isMutating({ mutationKey: currentPerkPageWritesKey }) > 0 || !beginWrite()) {
      return
    }

    setCurrentPage.mutate(
      { gameId: runeTarget.gameId, pageId },
      {
        onError: showError,
        onSuccess: () => {
          // Unless another one was picked meanwhile
          setPicked((now) => {
            return now === String(pageId) ? undefined : now
          })
        },
      },
    )
  }

  function readAgain() {
    for (const read of reads) {
      if (read.isError) {
        void read.refetch({ cancelRefetch: false })
      }
    }
  }

  function openSheet(next: RuneSheet) {
    leaveSheet()
    setSheet(next)
    setIsSheetOpen(true)
    // The sheet is for this page, even if the PC makes another the current one meanwhile
    setPicked(value)
  }

  // Asked through the query, so the list and Picks have the same word, and nothing read before it comes after
  async function readCurrentId() {
    await queryClient.cancelQueries({ queryKey: currentOptions.queryKey })

    const current = await queryClient.fetchQuery({ ...currentOptions, networkMode: 'always', retry: false, staleTime: 0 })

    return current?.id
  }

  async function writeRecommended(
    recommended: RecommendedPage,
    live: LiveRuneTarget,
    { setIsUsed, signal }: { setIsUsed: (isUsed: boolean) => void; signal: AbortSignal },
  ) {
    const use = { gameId: runeTarget.gameId, pageId: Number(value) }
    // One that failed may have gone through: only the client can tell, before anything is sent again
    const failedUses = findFailedPerkPageUses(queryClient, use)
    const isUnsure = failedUses.length > 0
    const start = queryClient.getQueryState(currentOptions.queryKey)
    // The page this goes over: another one told meanwhile was made current from the PC, and the player hasn't seen it
    let knownId = isUnsure || start?.isInvalidated ? undefined : start?.data?.id
    let knownReads = start?.dataUpdateCount ?? 0

    // The last good answer on the page in use since, if any, whoever asked for it
    function readToldId() {
      const told = queryClient.getQueryState(currentOptions.queryKey)

      return told && told.dataUpdateCount > knownReads ? told.data?.id : undefined
    }

    // Right before anything is sent. The player chose the page for this champion in this game: anything else by now and
    // The client keeps what it has
    async function assertSameTarget() {
      signal.throwIfAborted()
      await live.refreshSession()
      signal.throwIfAborted()

      if (!isWanted() || !live.isStill(runeTarget)) {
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
      readLcuNow(perksPagesDescriptor, transport),
      isUnsure ? readCurrentId() : undefined,
      live.refreshMap(),
    ])
    const page = currentPages?.find(({ id, isEditable }) => {
      return String(id) === value && isEditable
    })

    if (!page) {
      throw new Error('The page can no longer be written')
    }

    knownId = firstId ?? knownId
    await assertSameTarget()

    await saveRecommended.mutateAsync({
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
      await setRecommended.mutateAsync(use)
      // What was told before it no longer counts
      knownReads = queryClient.getQueryState(currentOptions.queryKey)?.dataUpdateCount ?? 0
    }

    knownId = page.id
    signal.throwIfAborted()
    setIsUsed(true)

    const [spell1, spell2] = recommended.spellIds

    // The client's recommender sets the spells it suggests along with the page
    if (spell1 && spell2) {
      await assertSameTarget()

      if (!isWanted() || !(await champSelect.changeSelection({ spell1Id: SpellId(spell1), spell2Id: SpellId(spell2) }))) {
        throw new Error('The client did not take the spells')
      }
    }
  }

  async function applyRecommended(recommended: RecommendedPage) {
    // Two taps may come before the button is disabled
    if (applying.current || queryClient.isMutating({ mutationKey: perkPageWritesKey }) > 0 || isSessionLocked(queryClient)) {
      return
    }

    // The recommender asks for the session itself before writing, so a new attempt can prove the lock has ended.
    write.current = champSelect.beginRuneWrite()

    const live = champSelect.watchRuneTarget()
    const attempt = new AbortController()
    const { signal } = attempt
    let isUsed = false

    applying.current = attempt

    setIsApplying(true)

    try {
      await writeRecommended(recommended, live, {
        setIsUsed: (next) => {
          isUsed = next
        },
        signal,
      })
    } catch {
      if (!signal.aborted) {
        showError()
      }
    } finally {
      live.stop()
      applying.current = undefined
      setIsApplying(false)
    }

    // With its page in use there's nothing to try again, even without its spells
    if (isUsed && !signal.aborted) {
      setIsSheetOpen(false)
    }
  }

  return (
    <div {...props(styles.root)}>
      <h2 {...props(text.heading2, styles.subtitle)}>{t('champSelect.selectRunes')}</h2>

      <ScrollArea contentStyle={styles.content} style={styles.scroll}>
        <RadioGroup aria-label={t('champSelect.runes')} style={styles.list} value={value} onValueChange={setPicked}>
          {pages.map((page) => {
            const isPicked = String(page.id) === value

            return (
              <div key={page.id} {...props(styles.row)}>
                <Radio label={page.name} style={styles.radio} value={String(page.id)} />

                {/* The actions show only on the picked page; the others keep their room hidden, so picking moves nothing */}
                <div
                  inert={!isPicked || !page.isEditable}
                  {...props(styles.actions, (!isPicked || !page.isEditable) && styles.hidden)}
                >
                  {runeTarget.suppressesRunes ? null : (
                    <IconButton
                      aria-label={t('lobby.quickPlay.recommender')}
                      disabled={runeTarget.championId === 0}
                      variant="filled"
                      onClick={() => {
                        openSheet('recommender')
                      }}
                    >
                      <Icon name="rune" />
                    </IconButton>
                  )}

                  <IconButton
                    aria-label={t('lobby.quickPlay.editPage', { name: page.name })}
                    disabled={!canWrite}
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
          })}
        </RadioGroup>

        {hasFailedRead && !isReading ? (
          <p role="alert" {...props(text.body3, styles.error)}>
            {t('errors.generic')}
          </p>
        ) : null}

        {/* In the error's place. Always there, so screen readers hear what comes into it */}
        <div role="status">
          {isTryingAgain ? <p {...props(text.body3, styles.error, styles.loading)}>{t('common.loading')}</p> : null}
        </div>
      </ScrollArea>

      {editorPage ? (
        <RunePageEditor
          hasError={savePage.isError}
          isSaving={isWriting || isApplying || isReading}
          open={isEditorOpen}
          page={editorPage}
          onOpenChange={handleOpenChange}
          onRetry={hasFailedRead ? readAgain : undefined}
          onSave={(runes) => {
            saveEdited({ ...editorPage, ...runes })
          }}
        />
      ) : null}

      <RuneRecommender
        championId={runeTarget.championId}
        isApplying={isWriting || isApplying}
        mapId={runeTarget.mapId}
        open={isSheetOpen && sheet === 'recommender' && !runeTarget.suppressesRunes}
        position={runeTarget.position}
        onApply={(page) => {
          void applyRecommended(page)
        }}
        onOpenChange={handleOpenChange}
      />

      <ChampSelectAction
        disabled={isReading || isSettingCurrent || (!hasFailedRead && (!pickedPage || !canWrite || value === currentId))}
        label={t(hasFailedRead || isTryingAgain ? 'common.retry' : 'createLobby.confirm')}
        slot={actionSlot}
        onClick={() => {
          if (hasFailedRead) {
            readAgain()
          } else if (pickedPage) {
            makeCurrent(pickedPage.id)
          }
        }}
      />
    </div>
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
