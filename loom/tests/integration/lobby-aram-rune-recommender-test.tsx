import { flush } from 'solid-js'

import { LcuPaths, type LcuResult } from '@shoma/protocol-contract'
import { describe, expect, test, vi } from 'vitest'

import { RuneRecommender } from '@/features/champ-select/components/rune-recommender'

import {
  ARAM_PAGE,
  editEight,
  EIGHT,
  listEight,
  MINE,
  openAramRunePanel,
  PRESET,
  RUNES_FULL,
  SAVE,
  SAVE_8,
  SEVEN,
  SPELLS,
  USE,
} from '../helpers/lobby-aram-runes'
import {
  click,
  clickInSheet,
  closeSheet,
  confirmSheet,
  createChampSelectSession,
  emit,
  findButton,
  findSheetButton,
  getActiveTransport,
  hold,
  holdNextRead,
  interceptRequest,
  lobbyHarness,
  openRunesTab,
  pickSheetRune,
  pressRadio,
  queryRadios,
  readAlerts,
  readCalls,
  readPickedRadios,
  readRadioRows,
  readUsedPages,
  Recommender,
  recoverPerksRead,
  render,
  RUNES,
  settle,
  setupLobbyHarness,
  STYLES,
  tellCurrentPage,
} from '../helpers/lobby-harness'

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return () => {
        return getActiveTransport()
      }
    },
  }
})

setupLobbyHarness()

// Editing 8, with 7 in use and a client that keeps what it's sent, and has no page it was told to delete
async function editPage8WithKeep(): Promise<void> {
  lobbyHarness.queryDefaults = {
    retryDelay: (count: number) => {
      return 100 * 2 ** count
    },
  }

  await editEight(SEVEN)

  interceptRequest(async (next, { body, method, path }) => {
    const answer = await next(path, method, body)

    if (path === LcuPaths.perks.page(8) && answer.status === 200) {
      lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN, body])
    }

    return answer
  })
}

async function savePage8Shard(): Promise<void> {
  await editPage8WithKeep()
  await pickSheetRune(5011)
  lobbyHarness.replies.set(LcuPaths.perks.pages, 500)
  await confirmSheet()
}

// The client answers the write, but not the read that follows it
async function saveUnread(reply: LcuResult): Promise<() => void> {
  await editEight(SEVEN)

  let isUnread = false

  interceptRequest(async (next, { body, method, path }) => {
    const answer = await next(path, method, body)

    if (path === LcuPaths.perks.page(8)) {
      isUnread = true
    }

    return isUnread && path === LcuPaths.perks.pages ? reply : answer
  })

  await confirmSheet()
  await settle(500)

  return () => {
    isUnread = false
  }
}

describe('the rune recommender in ARAM', () => {
  test("asks for the map's pages without a position, as the client does", async () => {
    lobbyHarness.transport.setState(RUNES, [ARAM_PAGE])
    await render(Recommender)

    expect(queryRadios()).toHaveLength(1)
    expect(findButton('Confirm')?.disabled).toBe(false)
  })

  test('tells an error, which can be tried again, from an empty answer', async () => {
    lobbyHarness.replies.set(RUNES, 500)
    await render(Recommender)
    expect(readAlerts()).toEqual(['Something went wrong.'])

    lobbyHarness.replies.clear()
    lobbyHarness.transport.setState(RUNES, [])
    await click('Retry')
    expect(readAlerts()).toEqual([])
    expect(document.body.textContent).toContain('No recommendations')
  })

  test.each([
    [2400, true],
    [2400, undefined],
    [450, true],
  ] as const)('hides the whole rune panel in queue %s with suppression %s', async (id, suppressed) => {
    await openAramRunePanel(id, { id, suppressed })

    expect(findButton('Recommender')).toBeUndefined()
    expect(findButton('Edit Mine')).toBeUndefined()
    expect(document.querySelector('[role="radiogroup"]')).toBeNull()
    expect(readCalls()).toEqual([])
  })

  test.each([
    ['the map allows it', { id: 450, suppressed: false }],
    ['the map does not say', { id: 450 }],
    ['the client does not answer', null],
    ['only the last game, in another queue, hid them', { id: 2400, suppressed: true }],
    ['only the last game, in the same queue, hid them', { gameId: 77, id: 450, suppressed: true }],
    ['what hid them does not say which game it is', { mapId: 11, suppressed: true }],
  ])('stays when %s', async (_name, gameflow) => {
    await openAramRunePanel(450, gameflow)
    expect(findButton('Edit Mine')).toBeDefined()
    await click('Recommender')

    expect(queryRadios(document.querySelector('[role="dialog"]') ?? document)).toHaveLength(1)
    expect(readAlerts()).toEqual([])
  })

  test("waits for the map instead of asking for Summoner's Rift", async () => {
    const requestedPaths: string[] = []

    interceptRequest((next, { body, method, path }) => {
      requestedPaths.push(path)

      return next(path, method, body)
    })

    await render(() => {
      return (
        <RuneRecommender
          open
          championId={103}
          isApplying={false}
          mapId={null}
          position=""
          onApply={() => {}}
          onOpenChange={() => {}}
        />
      )
    })

    expect(document.querySelector('[role="status"], [aria-label="Loading"], [aria-label="Loading..."]')).not.toBeNull()

    expect(
      requestedPaths.filter((path) => {
        return path.includes('recommended-pages')
      }),
    ).toEqual([])
  })

  test.each([
    ['an error with an empty list', [], 500],
    ['an error with pages', [ARAM_PAGE], 500],
    ['pages that are not pages', [{}], 200],
    ['an answer that is no list', { errorCode: 'RPC_ERROR' }, 200],
    ['no such answer', { errorCode: 'RESOURCE_NOT_FOUND' }, 404],
  ])('%s is an error, not an empty or a good answer', async (_name, content, status) => {
    lobbyHarness.transport.setState(RUNES, content, status)
    await render(Recommender)

    expect(readAlerts()).toEqual(['Something went wrong.'])
    expect(document.body.textContent).not.toContain('No recommendations')
    expect(findButton('Confirm')?.disabled).toBe(true)
  })

  test('pages that failed to load again cannot be confirmed until they do', async () => {
    lobbyHarness.transport.setState(RUNES, [ARAM_PAGE])
    await render(Recommender)
    expect(findButton('Confirm')?.disabled).toBe(false)

    lobbyHarness.replies.set(RUNES, 500)
    await lobbyHarness.queryClient.invalidateQueries()
    await settle()
    expect(readAlerts()).toEqual(['Something went wrong.'])
    expect(queryRadios()).toHaveLength(0)
    expect(findButton('Confirm')?.disabled).toBe(true)

    lobbyHarness.replies.clear()
    await click('Retry')
    expect(readAlerts()).toEqual([])
    expect(findButton('Confirm')?.disabled).toBe(false)
  })

  test('its pages cannot be confirmed while they are asked for again', async () => {
    lobbyHarness.transport.setState(RUNES, [ARAM_PAGE])
    await render(Recommender)

    const release = hold(`GET ${RUNES}`)

    void lobbyHarness.queryClient.invalidateQueries()
    await settle()
    expect(findSheetButton('Confirm')?.disabled).toBe(true)

    await release()
    expect(findSheetButton('Confirm')?.disabled).toBe(false)
  })

  test('writes the page it opened on, makes it the current one, and only then sets the spells', async () => {
    await openAramRunePanel(450, { id: 450, suppressed: false })
    await click('Recommender')

    const release = hold(USE)

    await confirmSheet()
    expect(readCalls()).toEqual([SAVE, USE])

    await release()
    expect(readCalls()).toEqual([SAVE, USE, SPELLS])
    expect(lobbyHarness.calls[2]?.body).toEqual({ spell1Id: 4, spell2Id: 32 })
  })

  test("another page made current from the PC doesn't change the one it writes", async () => {
    await openAramRunePanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    lobbyHarness.transport.setState(LcuPaths.perks.currentPage, PRESET)
    await lobbyHarness.queryClient.invalidateQueries({ queryKey: ['lcu'] })
    await settle()

    const release = hold(USE)

    await confirmSheet()
    lobbyHarness.transport.setState(LcuPaths.perks.currentPage, MINE)
    await release()

    expect(readCalls()).toEqual([SAVE, USE, SPELLS])
    expect(lobbyHarness.calls[1]?.body).toBe(7)
  })

  test.each([
    ['is no longer editable', [{ ...MINE, isEditable: false }, PRESET]],
    ['is gone', [PRESET]],
  ])('writes nothing when the page %s in the client', async (_name, pages) => {
    await openAramRunePanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    lobbyHarness.transport.setState(LcuPaths.perks.pages, pages)
    await confirmSheet()

    expect(lobbyHarness.calls).toEqual([])
    expect(document.body.textContent).toContain('Something went wrong.')
  })

  test.each([
    ['the champion changes', createChampSelectSession({ championId: 22 }), 200],
    ['another game starts', createChampSelectSession({ gameId: 2 }), 200],
    ['champ select ends', null, 404],
  ])('stops at the page when %s while it saves', async (_name, session, status) => {
    await openAramRunePanel(450, { id: 450, suppressed: false })
    await click('Recommender')

    const release = hold(SAVE)

    await confirmSheet()
    // No second tap meanwhile
    expect(findSheetButton('Confirm')?.disabled).toBe(true)
    await emit(LcuPaths.champSelect.session, session, status)
    await release()

    expect(readCalls()).toEqual([SAVE])
  })

  test('its editor saves the page and makes it the current one, and says in its sheet what fails', async () => {
    const mine = { ...MINE, selectedPerkIds: [8010, 9111, 9104, 8014, 8446, 8451, 5005, 5008, 5001] }

    lobbyHarness.transport.setState(LcuPaths.perks.styles, STYLES)
    await openAramRunePanel(450, { id: 450, suppressed: false })
    await emit(LcuPaths.perks.pages, [mine, PRESET])
    await lobbyHarness.queryClient.invalidateQueries({ queryKey: ['lcu'] })
    await settle()
    await click('Edit Mine')
    lobbyHarness.replies.set(SAVE, 500)
    await confirmSheet()
    expect(readCalls()).toEqual([SAVE])
    expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe("Couldn't save your pick.")

    lobbyHarness.replies.clear()
    await confirmSheet()
    await settle(500)
    expect(readCalls()).toEqual([SAVE, SAVE, USE])
    expect(lobbyHarness.calls[1]?.body).toEqual(mine)
    expect(findSheetButton('Confirm')).toBeUndefined()
  })

  describe('left while its editor saves', () => {
    const PAGES = `GET ${LcuPaths.perks.pages}`

    test('an editor stays closed after its page becomes editable again', async () => {
      using warn = vi.spyOn(console, 'warn')

      await editEight(SEVEN)
      expect(findSheetButton('Confirm')).toBeDefined()

      lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN, { ...EIGHT, isEditable: false }])
      await lobbyHarness.queryClient.invalidateQueries({ queryKey: ['lcu'] })
      await settle(500)
      expect(document.body.textContent).toContain('Something went wrong.')

      lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN, EIGHT])
      await lobbyHarness.queryClient.invalidateQueries({ queryKey: ['lcu'] })
      await settle()
      expect(findSheetButton('Confirm')).toBeUndefined()
      expect(findButton('Edit Eight')).toBeDefined()
      expect(warn).not.toHaveBeenCalled()
    })

    test('a pick follows later PC changes once confirmed with the sheet closed', async () => {
      await editEight(SEVEN)
      await tellCurrentPage(EIGHT)
      await tellCurrentPage(SEVEN)
      await closeSheet()
      expect(readPickedRadios()).toEqual(['Eight'])

      await tellCurrentPage(EIGHT)
      await tellCurrentPage(SEVEN)
      expect(readPickedRadios()).toEqual(['Seven'])
    })

    test('picking the current page again releases the local override', async () => {
      await listEight(SEVEN)
      await pressRadio('Seven')
      expect(readPickedRadios()).toEqual(['Seven'])

      await tellCurrentPage(EIGHT)
      expect(readPickedRadios()).toEqual(['Eight'])
    })

    test.each([
      ['the page is saved', 200],
      ['the page is saved', 500],
      ['the pages are read again', 200],
    ])('makes no page current over the next one: %s (%i)', async (stage, status) => {
      await editEight(EIGHT)
      lobbyHarness.replies.set(SAVE_8, status)

      const release = hold(
        stage === 'the page is saved' ? SAVE_8 : `${PAGES} #${(lobbyHarness.reads.get(LcuPaths.perks.pages) ?? 0) + 1}`,
      )

      await confirmSheet()
      await closeSheet()
      await pressRadio('Seven')

      if (stage === 'the pages are read again') {
        // Which of them there are isn't known until then
        expect(findButton('Confirm')?.disabled).toBe(true)
        await release()
      }

      await click('Confirm')
      expect(readUsedPages(USE)).toEqual([7])
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE])
      expect(readUsedPages(USE)).toEqual([7])
      expect(readPickedRadios()).toEqual(['Seven'])
      expect(document.body.textContent).not.toContain('Something went wrong.')
      expect(readAlerts()).toEqual([])
    })

    test.each([200, 500])('leaves the next editor alone once the page is on its way to be current (%i)', async (status) => {
      await editEight(SEVEN)
      lobbyHarness.replies.set(USE, status)

      const release = hold(USE)

      await confirmSheet()
      expect(readCalls()).toEqual([SAVE_8, USE])
      // Nor twice
      findSheetButton('Confirm')?.click()
      await settle()
      expect(readCalls()).toEqual([SAVE_8, USE])
      await closeSheet()
      await pressRadio('Seven')
      await click('Edit Seven')
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE])
      expect(findSheetButton('Confirm')?.disabled).toBe(false)
      expect(document.body.textContent).not.toContain('Something went wrong.')
      await confirmSheet()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE, SAVE, USE])
      expect(readUsedPages(USE)).toEqual([8, 7])
    })

    test.each([200, 500])('from another tab makes nothing current, nor saves twice once back (%i)', async (status) => {
      await editEight(SEVEN)
      lobbyHarness.replies.set(SAVE_8, status)

      const release = hold(SAVE_8)

      await confirmSheet()
      lobbyHarness.showRunesTab(false)
      lobbyHarness.showRunesTab(true)
      await settle(100)
      await pressRadio('Eight')
      expect(findButton('Edit Eight')?.disabled).toBe(true)
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8])
      await click('Edit Eight')
      expect(findSheetButton('Confirm')?.disabled).toBe(false)
      expect(readAlerts()).toEqual([])
    })

    describe('saved, with the pages not told again', () => {
      const FAILED: [string, LcuResult][] = [
        ['a failure', { content: { errorCode: 'RPC_ERROR', httpStatus: 500 }, status: 500 }],
        ['a good answer without a list', { content: { errorCode: 'RPC_ERROR' }, status: 200 }],
      ]

      test.each(FAILED)('says so and keeps the list, to use it without saving it twice: %s', async (_name, reply) => {
        const recover = await saveUnread(reply)

        expect(readCalls()).toEqual([SAVE_8])
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(findSheetButton('Confirm')).toBeUndefined()
        expect(readRadioRows()).toEqual(['Seven', 'Eight'])
        expect(readPickedRadios()).toEqual(['Eight'])

        // Still nothing to go by
        await click('Retry')
        expect(findButton('Edit Eight')?.disabled).toBe(true)
        expect(findButton('Confirm')).toBeUndefined()

        recover()
        await click('Retry')
        expect(readAlerts()).toEqual([])
        await click('Confirm')
        await settle(100)
        expect(readCalls()).toEqual([SAVE_8, USE])
        expect(readUsedPages(USE)).toEqual([8])
        expect(readPickedRadios()).toEqual(['Eight'])
      })

      test("a read that fails once is asked again, as the app's queries are, and the page is used", async () => {
        lobbyHarness.queryDefaults = {}

        const recover = await saveUnread({ content: null, status: 500 })

        expect(readCalls()).toEqual([SAVE_8])
        recover()
        await settle(1200)
        expect(readCalls()).toEqual([SAVE_8, USE])
        expect(readUsedPages(USE)).toEqual([8])
        expect(document.body.textContent).not.toContain('Something went wrong.')
      })

      test.each<[string, object[]]>([
        ['none', []],
        ['the others', [SEVEN]],
      ])('makes no page current that a good answer leaves out: %s', async (_name, pages) => {
        await saveUnread({ content: pages, status: 200 })
        expect(readCalls()).toEqual([SAVE_8])
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(findSheetButton('Confirm')).toBeUndefined()
        expect(readRadioRows()).toHaveLength(pages.length)
      })
    })

    // Asked again three times, as the app's queries are, only sooner
    describe('with pages the client has not confirmed', () => {
      const STAGES = ['while they are asked again', 'once that failed for good'] as const
      const WAYS = ['closing its sheet', 'from another tab'] as const
      const READ_FAILED = 1000
      const OTHER_KEYSTONE = 8005

      describe.each(STAGES)('%s', (stage) => {
        async function reachStage(): Promise<void> {
          if (stage === 'once that failed for good') {
            await settle(READ_FAILED)
          }
        }

        test.each(WAYS)('no editor opens on them, and the next one keeps what was saved: %s', async (way) => {
          await savePage8Shard()
          await reachStage()

          if (way === 'closing its sheet') {
            await closeSheet()
          } else {
            await openRunesTab(false)
            await openRunesTab(true)
            await pressRadio('Eight')
          }

          expect(readRadioRows()).toEqual(['Seven', 'Eight'])
          expect(findButton('Edit Eight')?.disabled).toBe(true)
          await click('Edit Eight').catch(() => {})
          expect(findSheetButton('Confirm')).toBeUndefined()
          await recoverPerksRead(READ_FAILED)
          await click('Edit Eight')
          await pickSheetRune(OTHER_KEYSTONE)
          await confirmSheet()
          await settle(100)
          expect(readCalls()).toEqual([SAVE_8, SAVE_8, USE])

          expect(lobbyHarness.calls[1]?.body).toMatchObject({
            selectedPerkIds: [OTHER_KEYSTONE, 9111, 9104, 8014, 8446, 8451, 5005, 5008, 5011],
          })
        })

        test('makes no page current that is gone by the time they are told', async () => {
          await savePage8Shard()
          await reachStage()
          await closeSheet()
          expect(findButton('Confirm')?.disabled ?? true).toBe(true)
          lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN])
          await recoverPerksRead(READ_FAILED)
          expect(readRadioRows()).toEqual(['Seven'])
          expect(findButton('Confirm')?.disabled).toBe(true)
          expect(readCalls()).toEqual([SAVE_8])
        })

        test('the page in use is only made so once, with the pages to ask for again', async () => {
          await editPage8WithKeep()
          await pickSheetRune(5011)

          const release = hold(USE)

          await confirmSheet()
          lobbyHarness.replies.set(LcuPaths.perks.pages, 500)
          await release()
          await reachStage()

          if (stage === 'once that failed for good') {
            expect(findSheetButton('Confirm')).toBeUndefined()
            expect(readAlerts()).toEqual(['Something went wrong.'])
          } else {
            await closeSheet()
          }

          await recoverPerksRead(READ_FAILED)
          expect(readAlerts()).toEqual([])
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(findButton('Confirm')?.disabled).toBe(true)
          expect(readUsedPages(USE)).toEqual([8])
          await pressRadio('Seven')
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8, 7])
        })
      })

      test.each([
        ['the old one last', 'from another tab'],
        ['the old one first', 'from another tab'],
        ['the old one last', 'staying'],
        ['the old one first', 'staying'],
      ])('an answer from before does not bring back a page that is gone: %s, %s', async (order, way) => {
        await savePage8Shard()
        await settle(READ_FAILED)
        lobbyHarness.replies.clear()

        const releaseOld = holdNextRead(LcuPaths.perks.pages, 1)

        await click('Retry')

        if (way !== 'staying') {
          await openRunesTab(false)
        }

        lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN])

        const releaseNew = holdNextRead(LcuPaths.perks.pages, 1)

        if (way === 'staying') {
          void lobbyHarness.queryClient.invalidateQueries({ queryKey: ['lcu'] })
          await settle()
        } else {
          await openRunesTab(true)
        }

        const releases = order === 'the old one last' ? [releaseNew, releaseOld] : [releaseOld, releaseNew]

        await releases[0]?.()

        if (order === 'the old one first') {
          // Not even for a while
          expect(findButton('Edit Eight')?.disabled ?? true).toBe(true)
        } else {
          expect(readRadioRows()).toEqual(['Seven'])
        }

        await releases[1]?.()
        expect(readRadioRows()).toEqual(['Seven'])
        expect(readCalls()).toEqual([SAVE_8])
      })

      test('a page the client will not make current is asked for before trying again', async () => {
        await editPage8WithKeep()
        lobbyHarness.replies.set(USE, 404)
        lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN, EIGHT])

        const release = hold(USE)

        await confirmSheet()
        lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN])
        await release()
        await settle(500)
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(readRadioRows()).toEqual(['Seven'])
        expect(findButton('Confirm')?.disabled).toBe(true)
        expect(readCalls()).toEqual([SAVE_8, USE])
      })

      test('a page gone as it is saved closes its editor, which says so', async () => {
        await editPage8WithKeep()
        lobbyHarness.replies.set(SAVE_8, 404)
        lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN])
        await confirmSheet()
        await settle(500)
        expect(findSheetButton('Confirm')).toBeUndefined()
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(readRadioRows()).toEqual(['Seven'])
        expect(readCalls()).toEqual([SAVE_8])
      })

      test.each([
        ['as it was', RUNES_FULL, 5011],
        ['with other runes', [OTHER_KEYSTONE, ...RUNES_FULL.slice(1)], 5001],
      ])('an open editor asks again too, and goes on from the page %s', async (_name, selectedPerkIds, shard) => {
        await editPage8WithKeep()
        await pickSheetRune(5011)
        lobbyHarness.replies.set(LcuPaths.perks.pages, 500)
        void lobbyHarness.queryClient.invalidateQueries({ queryKey: ['lcu'] })
        await settle()
        expect(findSheetButton('Confirm')?.disabled).toBe(true)
        await settle(READ_FAILED)
        lobbyHarness.replies.clear()
        lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN, { ...EIGHT, selectedPerkIds }])
        await clickInSheet('Retry')
        expect(lobbyHarness.calls).toEqual([])
        await confirmSheet()
        await settle(100)
        expect(readCalls()).toEqual([SAVE_8, USE])
        expect(lobbyHarness.calls[0]?.body).toMatchObject({ selectedPerkIds: [...selectedPerkIds.slice(0, -1), shard] })
      })
    })

    test('saved but not made current, is not saved again to try, and two taps try once', async () => {
      await editEight(SEVEN)
      lobbyHarness.replies.set(USE, 500)
      await confirmSheet()
      await settle(500)
      expect(findSheetButton('Confirm')).toBeUndefined()
      expect(document.body.textContent).toContain('Something went wrong.')
      lobbyHarness.replies.clear()

      const button = findButton('Confirm')

      button?.click()
      button?.click()
      flush()
      await settle()
      expect(readCalls()).toEqual([SAVE_8, USE, USE])
      expect(readUsedPages(USE)).toEqual([8, 8])
    })

    test('two taps in the same instant save it once', async () => {
      await editEight(SEVEN)

      const button = findSheetButton('Confirm')

      button?.click()
      button?.click()
      flush()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE])
    })

    test('nor does the recommender, closed as it writes', async () => {
      await editEight(EIGHT)
      await closeSheet()
      await click('Recommender')

      const release = hold(SAVE_8)

      await confirmSheet()
      await closeSheet()
      await pressRadio('Seven')
      await click('Confirm')
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE_8, USE])
      expect(readUsedPages(USE)).toEqual([7])
      expect(readPickedRadios()).toEqual(['Seven'])
      expect(document.body.textContent).not.toContain('Something went wrong.')
    })
  })

  const ALL = [SAVE, USE, SPELLS]

  describe.each([
    ['its pages', LcuPaths.perks.pages],
    ['the game', LcuPaths.gameflow.session],
    ['champ select', LcuPaths.champSelect.session],
  ])('while the client is asked for %s', (_name, path) => {
    test.each([
      ['another champion comes', createChampSelectSession({ championId: 22 }), []],
      ['another game starts', createChampSelectSession({ gameId: 2 }), []],
      ['nothing changes', createChampSelectSession(), ALL],
    ])('%s', async (_change, session, sent) => {
      await openAramRunePanel(450, { id: 450, suppressed: false })
      await click('Recommender')

      const release = hold(`GET ${path}`)

      await confirmSheet()
      expect(lobbyHarness.calls).toEqual([])
      await emit(LcuPaths.champSelect.session, session)
      await release()

      expect(readCalls()).toEqual(sent)
    })
  })

  test('a second tap after the client moved on, with no event here, writes no more than the first', async () => {
    await openAramRunePanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    lobbyHarness.transport.setState(LcuPaths.champSelect.session, createChampSelectSession({ championId: 22 }))
    await confirmSheet()
    await confirmSheet()

    expect(lobbyHarness.calls).toEqual([])
  })

  test("the game's own data failing stops nothing", async () => {
    await openAramRunePanel(450, null)
    await click('Recommender')
    await confirmSheet()
    expect(readCalls()).toEqual(ALL)
  })

  test('nor does it failing once open', async () => {
    await openAramRunePanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    lobbyHarness.replies.set(LcuPaths.gameflow.session, 500)
    await confirmSheet()
    expect(readCalls()).toEqual(ALL)
  })

  test('says so when the page went through and its spells did not', async () => {
    await openAramRunePanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    lobbyHarness.replies.set(SPELLS, 500)
    await confirmSheet()

    expect(readCalls()).toEqual(ALL)
    expect(document.body.textContent).toContain('Something went wrong.')
  })

  test('sets no spells when the page could not be made current, nor for a champion that came meanwhile', async () => {
    await openAramRunePanel(450, { id: 450, suppressed: false })
    await click('Recommender')
    lobbyHarness.replies.set(USE, 500)
    await confirmSheet()
    expect(readCalls()).toEqual([SAVE, USE])

    // It still has the other one
    lobbyHarness.transport.setState(LcuPaths.perks.currentPage, PRESET)
    lobbyHarness.replies.clear()

    const release = hold(USE)

    await confirmSheet()
    await emit(LcuPaths.champSelect.session, createChampSelectSession({ championId: 22 }))
    await release()
    expect(readCalls()).toEqual([SAVE, USE, SAVE, USE])
  })
})
