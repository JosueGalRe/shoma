import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test, vi } from 'vitest'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { perksCurrentPageDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { editEight, EIGHT, listEight, SAVE_8, SEVEN, SPELLS, USE } from '../helpers/lobby-aram-runes'
import {
  canGoOn,
  click,
  closeSheet,
  confirmSheet,
  createChampSelectSession,
  emit,
  findButton,
  findKeystone,
  findSheetButton,
  getActiveTransport,
  hold,
  holdNextRead,
  lobbyHarness,
  openChampSelectTab,
  pressRadio,
  readAlerts,
  readCalls,
  readCurrentPageId,
  readPickedRadios,
  readUsedPages,
  render,
  settle,
  settleReads,
  setupLobbyHarness,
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

const CURRENT = LcuPaths.perks.currentPage

async function openList(start = editEight): Promise<void> {
  lobbyHarness.queryDefaults = {
    retryDelay: (count: number) => {
      return 50 * 2 ** count
    },
  }

  lobbyHarness.transport.setState(LcuPaths.perks.perks, [
    { iconPath: '/lol-game-data/assets/8010.png', id: 8010, longDesc: '', name: '8010' },
  ])

  await start(SEVEN)
}

// The app asks again for a failed read after a while, by itself
async function rejectRecommenderUse(current: object, currentStatus = 200): Promise<void> {
  await openList(async (startPage) => {
    lobbyHarness.queryDefaults = { retryDelay: 300 }
    await listEight(startPage)
  })

  await click('Recommender')
  lobbyHarness.replies.set(USE, 500)
  lobbyHarness.transport.setState(CURRENT, current)

  if (currentStatus !== 200) {
    lobbyHarness.replies.set(CURRENT, currentStatus)
  }

  await confirmSheet()
  lobbyHarness.replies.clear()
}

async function startRecommenderCheck(isRetry: boolean, current: object = SEVEN): Promise<void> {
  await openList(listEight)
  await click('Recommender')

  if (isRetry) {
    lobbyHarness.replies.set(USE, 500)
    await confirmSheet()
    lobbyHarness.replies.clear()
    lobbyHarness.transport.setState(CURRENT, current)
    lobbyHarness.calls = []
  }
}

describe('the rune recommender in ARAM', () => {
  describe('left while its editor saves', () => {
    // Asked again three times too, only sooner
    describe('with the page in use not confirmed by the client', () => {
      const FAILURE = { errorCode: 'RPC_ERROR', httpStatus: 500 }

      test.each([
        { content: FAILURE, name: 'an error', pagesStatus: 0, status: 500 },
        { content: FAILURE, name: 'an error in a good answer', pagesStatus: 0, status: 200 },
        { content: { ...FAILURE, httpStatus: 404 }, name: 'a missing one', pagesStatus: 0, status: 404 },
        { content: null, name: 'null', pagesStatus: 0, status: 200 },
        { content: null, name: 'no content', pagesStatus: 0, status: 204 },
        { content: { ...SEVEN, id: 2_147_483_648 }, name: 'an id that is not an int32', pagesStatus: 0, status: 200 },
        { content: FAILURE, name: 'an error, and none for the pages either', pagesStatus: 500, status: 500 },
      ])('$name keeps the page it had, which is not made current again', async ({ content, pagesStatus, status }) => {
        await openList()
        await closeSheet()
        lobbyHarness.replies.set(USE, 404)
        lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN])

        const release = hold(USE)

        await click('Confirm')
        lobbyHarness.transport.setState(CURRENT, content, status)

        if (pagesStatus > 0) {
          lobbyHarness.replies.set(LcuPaths.perks.pages, pagesStatus)
        }

        await release()
        await settleReads()
        await openChampSelectTab('picks')
        expect(findKeystone()).not.toBeNull()
        await openChampSelectTab('runes')
        await pressRadio('Seven')
        lobbyHarness.replies.clear()
        // The pages alone don't tell
        await click('Retry')
        await settleReads()
        expect(readUsedPages(USE)).toEqual([8])
        lobbyHarness.transport.setState(CURRENT, SEVEN)
        await click('Retry')
        expect(readPickedRadios()).toEqual(['Seven'])
        expect(readAlerts()).toEqual([])
        expect(canGoOn()).toBe(false)
        expect(readUsedPages(USE)).toEqual([8])
      })

      describe.each([
        ['made current all the same', true],
        ['not made current', false],
      ])('a rejected page, %s', (_name, isUsed) => {
        test.each([
          { fails: false, from: 'the list', order: 'the page in use comes last', path: CURRENT },
          { fails: false, from: 'the list', order: 'the pages come last', path: LcuPaths.perks.pages },
          { fails: true, from: 'the list', order: 'the page in use fails', path: CURRENT },
          { fails: true, from: 'the list', order: 'the pages fail', path: LcuPaths.perks.pages },
          { fails: false, from: 'its editor', order: 'the page in use comes last', path: CURRENT },
          { fails: true, from: 'its editor', order: 'the page in use fails', path: CURRENT },
        ])('is only sent again from $from once that is known: $order', async ({ fails, from, path }) => {
          await openList()

          if (from === 'the list') {
            await closeSheet()
          }

          const sent = from === 'the list' ? [USE] : [SAVE_8, USE]

          lobbyHarness.replies.set(USE, 500)

          const releaseUse = hold(USE)

          await (from === 'the list' ? click('Confirm') : confirmSheet())
          lobbyHarness.transport.setState(CURRENT, isUsed ? EIGHT : SEVEN)

          const release = fails ? undefined : hold(`GET ${path} #${(lobbyHarness.reads.get(path) ?? 0) + 1}`)

          if (fails) {
            lobbyHarness.replies.set(path, 500)
          }

          await releaseUse()
          await settle(200)
          expect(findSheetButton('Confirm')).toBeUndefined()
          expect(canGoOn()).toBe(false)

          if (release) {
            await release()
          } else {
            await settleReads()
            lobbyHarness.replies.delete(path)
            await click('Retry')
          }

          lobbyHarness.replies.clear()
          expect(readCalls()).toEqual(sent)
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(canGoOn()).toBe(!isUsed)

          // Another one, or this one when it wasn't
          await pressRadio(isUsed ? 'Seven' : 'Eight')
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8, isUsed ? 7 : 8])
        })
      })

      test.each(['waiting', 'closing its editor', 'from another tab'])(
        'a page in use, with neither read back, is sent once: %s',
        async (way) => {
          await openList()

          const release = hold(USE)

          await confirmSheet()
          lobbyHarness.replies.set(CURRENT, 500)
          lobbyHarness.replies.set(LcuPaths.perks.pages, 500)
          await release()

          if (way === 'closing its editor') {
            await closeSheet()
          } else if (way === 'from another tab') {
            await openChampSelectTab('picks')
            await openChampSelectTab('runes')
          }

          await settleReads()
          lobbyHarness.replies.clear()
          await click('Retry')
          expect(canGoOn()).toBe(false)
          expect(readCalls()).toEqual([SAVE_8, USE])
          await pressRadio('Seven')
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8, 7])
        },
      )

      // Nor by the pages, which have it as the current one
      describe.each([
        ['a missing one', 404],
        ['null', 200],
        ['no content', 204],
      ])('told as %s', (_answer, status) => {
        test.each([
          ['made current with an error', 500],
          ['made current, and its editor closed', 200],
        ])('a page %s is sent once', async (_name, useStatus) => {
          await openList()
          lobbyHarness.replies.set(USE, useStatus)

          const release = hold(USE)

          await confirmSheet()
          lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN, { ...EIGHT, current: true }])
          lobbyHarness.replies.set(CURRENT, status)
          await release()
          await closeSheet()
          await settleReads()
          expect(findButton('Confirm')).toBeUndefined()
          await click('Retry')
          await settleReads()
          expect(findButton('Confirm')).toBeUndefined()
          await openChampSelectTab('picks')
          expect(findKeystone()).not.toBeNull()
          await openChampSelectTab('runes')
          await pressRadio('Eight')
          lobbyHarness.replies.clear()
          lobbyHarness.transport.setState(CURRENT, EIGHT)
          await click('Retry')
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(canGoOn()).toBe(false)
          expect(readCalls()).toEqual([SAVE_8, USE])
          await pressRadio('Seven')
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8, 7])
        })

        test('from the start, none is picked or sent until it is known', async () => {
          lobbyHarness.replies.set(CURRENT, status)
          await openList(listEight)
          await settleReads()
          expect(findButton('Edit Eight')?.disabled).toBe(true)
          expect(readAlerts()).toHaveLength(1)
          // A remount asks again, with nothing picked
          await openChampSelectTab('picks')
          await openChampSelectTab('runes')
          expect(readPickedRadios()).toEqual([])
          await pressRadio('Eight')
          await click('Retry')
          await settleReads()
          expect(findButton('Confirm')).toBeUndefined()
          expect(readCalls()).toEqual([])
          lobbyHarness.replies.clear()
          await click('Retry')
          expect(readAlerts()).toEqual([])
          await click('Confirm')
          expect(readUsedPages(USE)).toEqual([8])
        })
      })

      describe('by the recommender', () => {
        const SENT = [SAVE_8, USE, SPELLS]

        describe.each([
          ['the first one', undefined],
          ['one after a missing one', 404],
          ['one after null', 200],
          ['one after no content', 204],
        ])('a read from before it, %s, does not tell', (_read, status) => {
          test.each([
            ['made current', 200, 'runes'],
            ['made current with an error', 500, 'runes'],
            ['made current, seen from another tab', 200, 'picks'],
            ['made current with an error, seen from another tab', 500, 'picks'],
          ] as const)('%s', async (_name, useStatus, tab) => {
            let release = hold(`GET ${CURRENT}`)

            await openList(async (current) => {
              if (status) {
                await release()
                lobbyHarness.replies.set(CURRENT, status)
                lobbyHarness.queryDefaults = { retryDelay: 300 }
              }

              await listEight(current)

              if (status) {
                lobbyHarness.replies.delete(CURRENT)
                release = hold(`GET ${CURRENT}`)
              }
            })

            await settle(400)
            // The one held has left, with 7 in use
            expect(lobbyHarness.reads.get(CURRENT)).toBe(status ? 2 : 1)
            await click('Recommender')
            lobbyHarness.replies.set(USE, useStatus)

            const releaseUse = hold(USE)

            await confirmSheet()

            if (tab === 'picks') {
              lobbyHarness.showRunesTab(false, 'picks')
            }

            lobbyHarness.transport.setState(CURRENT, EIGHT)
            await releaseUse()
            await closeSheet()
            await release()
            await settleReads()
            expect(readCurrentPageId()).toBe(8)
            await openChampSelectTab('runes')
            expect(readPickedRadios()).toEqual(['Eight'])
            expect(canGoOn()).toBe(false)
            await pressRadio('Seven')
            await click('Confirm')
            expect(readUsedPages(USE)).toEqual([8, 7])
          })
        })

        test('sets the spells once the page is taken, whatever is still being read', async () => {
          await openList(listEight)
          await click('Recommender')

          // The recommender's own read of the pages comes first
          const releasePages = holdNextRead(LcuPaths.perks.pages, 2)
          const releaseCurrent = holdNextRead(CURRENT)

          await confirmSheet()
          await settle(500)
          expect(readCalls()).toEqual(SENT)
          expect(findSheetButton('Confirm')).toBeUndefined()
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(canGoOn()).toBe(false)
          await releasePages()
          await releaseCurrent()
          await settleReads()
          expect(readCalls()).toEqual(SENT)
          expect(readPickedRadios()).toEqual(['Eight'])
          expect(canGoOn()).toBe(false)
          expect(readAlerts()).toEqual([])
        })

        test.each([
          ['it is left', 200, null],
          ['the champion changes', 200, createChampSelectSession({ championId: 22 })],
          ['the client rejects it', 404, null],
        ])('sets no spells when %s meanwhile', async (name, useStatus, session) => {
          await openList(listEight)
          await click('Recommender')
          lobbyHarness.replies.set(USE, useStatus)

          const release = hold(USE)

          await confirmSheet()

          if (session) {
            await emit(LcuPaths.champSelect.session, session)
          } else if (name === 'it is left') {
            await openChampSelectTab('picks')
          }

          await release()
          await settleReads()
          expect(readCalls()).toEqual([SAVE_8, USE])
        })

        test.each([
          ['made current all the same', true, [SAVE_8, USE, SAVE_8, SPELLS]],
          ['not made current', false, [SAVE_8, USE, SAVE_8, USE, SPELLS]],
        ])('a rejected page, %s, is only sent again once that is known', async (_name, isUsed, sent) => {
          await openList(listEight)
          await click('Recommender')
          lobbyHarness.replies.set(USE, 500)
          lobbyHarness.transport.setState(CURRENT, isUsed ? EIGHT : SEVEN)
          await confirmSheet()
          lobbyHarness.replies.clear()
          lobbyHarness.replies.set(CURRENT, 404)
          await confirmSheet()
          expect(readCalls()).toEqual([SAVE_8, USE])
          expect(findSheetButton('Confirm')?.disabled).toBe(false)
          lobbyHarness.replies.clear()
          await confirmSheet()
          expect(readCalls()).toEqual(sent)
        })

        describe('tried again after the client rejected it', () => {
          const AGAIN = [SAVE_8, USE, SAVE_8]

          test.each([
            [
              'the pages are read',
              () => {
                return holdNextRead(LcuPaths.perks.pages)
              },
            ],
            [
              'it is saved',
              () => {
                return hold(SAVE_8)
              },
            ],
            [
              'the page in use is read',
              () => {
                return holdNextRead(CURRENT)
              },
            ],
          ])('stops when the PC makes another current while %s, and goes on once told', async (_stage, holdStage) => {
            await rejectRecommenderUse(EIGHT, 404)

            const release = holdStage()

            await confirmSheet()
            lobbyHarness.transport.setState(CURRENT, SEVEN)
            await settle(500)
            await release()
            await settleReads()
            expect(readCalls()).toEqual(AGAIN)
            expect(document.body.textContent).toContain('Something went wrong.')
            expect(readCurrentPageId()).toBe(7)
            await confirmSheet()
            expect(readCalls()).toEqual([...AGAIN, SAVE_8, USE, SPELLS])
            expect(readUsedPages(USE)).toEqual([8, 8])
          })

          test('is not made current twice when it was, after being read', async () => {
            await rejectRecommenderUse(SEVEN, 404)

            const release = holdNextRead(CURRENT)

            await confirmSheet()
            lobbyHarness.transport.setState(CURRENT, EIGHT)
            await settle(500)
            await release()
            await settleReads()
            expect(readCalls()).toEqual([...AGAIN, SPELLS])
            expect(readCurrentPageId()).toBe(8)
          })

          test.each(['read', 'still being read'])(
            'found in use, is so in the list and Picks, whatever was %s before',
            async (before) => {
              await openList(listEight)
              await click('Recommender')
              lobbyHarness.replies.set(USE, 500)

              const release = before === 'read' ? undefined : holdNextRead(CURRENT)

              await confirmSheet()
              lobbyHarness.replies.clear()
              lobbyHarness.transport.setState(CURRENT, EIGHT)
              await confirmSheet()
              await release?.()
              await settleReads()
              await settle(500)
              expect(readCalls()).toEqual([...AGAIN, SPELLS])
              expect(findSheetButton('Confirm')).toBeUndefined()
              expect(readPickedRadios()).toEqual(['Eight'])
              expect(canGoOn()).toBe(false)
              expect(readCurrentPageId()).toBe(8)
              await openChampSelectTab('picks')
              await openChampSelectTab('runes')
              expect(readPickedRadios()).toEqual(['Eight'])
            },
          )

          test('unread, leaves the list with Retry, which only reads', async () => {
            await rejectRecommenderUse(EIGHT)
            lobbyHarness.replies.set(CURRENT, 404)
            await confirmSheet()
            await closeSheet()
            expect(findButton('Confirm')).toBeUndefined()
            lobbyHarness.replies.clear()
            await click('Retry')
            await settleReads()
            expect(readPickedRadios()).toEqual(['Eight'])
            expect(canGoOn()).toBe(false)
            expect(readCalls()).toEqual([SAVE_8, USE])
          })

          test.each([
            ['once found in use', true],
            ['still unknown', false],
          ])('is a first time in the next game, %s', async (_name, isFound) => {
            await rejectRecommenderUse(EIGHT)

            if (isFound) {
              await confirmSheet()
            }

            await openChampSelectTab('picks')
            await emit(LcuPaths.champSelect.session, createChampSelectSession({ gameId: 2 }))
            lobbyHarness.transport.setState(CURRENT, SEVEN)
            lobbyHarness.replies.set(CURRENT, 404)
            await openChampSelectTab('runes')
            await pressRadio('Eight')
            await click('Recommender')

            const sent = readCalls()

            await confirmSheet()
            expect(readCalls()).toEqual([...sent, ...SENT])
          })

          test('is still in doubt after another one was rejected too', async () => {
            await rejectRecommenderUse(SEVEN)
            await closeSheet()
            await pressRadio('Seven')
            await click('Recommender')
            lobbyHarness.replies.set(USE, 500)
            await confirmSheet()
            await closeSheet()
            lobbyHarness.replies.clear()
            await pressRadio('Eight')
            await click('Recommender')
            lobbyHarness.replies.set(CURRENT, 404)

            const sent = readCalls()

            await confirmSheet()
            expect(readCalls()).toEqual(sent)
          })
        })

        describe('told of the page in use while the target is checked', () => {
          const SESSION = LcuPaths.champSelect.session

          describe.each([
            ['the first time', false, 2],
            ['tried again', true, 3],
          ])('before it is made current, %s', (_name, isRetry, check) => {
            test.each([
              ['another one, stops', { ...SEVEN, id: 9 }, [SAVE_8]],
              ['the picked one, is not made current twice', EIGHT, [SAVE_8, SPELLS]],
              ['the same one, goes on', SEVEN, SENT],
              ['nothing, goes on', null, SENT],
            ])('%s', async (_told, current, sent) => {
              await startRecommenderCheck(isRetry)

              const release = holdNextRead(SESSION, check)

              await confirmSheet()
              expect(readCalls()).toEqual([SAVE_8])
              await tellCurrentPage(current)
              await release()
              await settleReads()
              expect(readCalls()).toEqual(sent)
              expect(findSheetButton('Confirm') === undefined).toBe(sent.includes(SPELLS))
            })
          })

          describe.each([
            { before: [SAVE_8, USE], check: 3, isRetry: false, name: 'just made current' },
            { before: [SAVE_8, USE], check: 4, isRetry: true, name: 'tried again and made current' },
            { before: [SAVE_8], check: 4, isRetry: true, name: 'tried again and found in use' },
          ])('before its spells, $name', ({ before, check, isRetry, name }) => {
            test.each([
              ['another one, stops and can go on', SEVEN, false],
              ['the picked one, goes on', EIGHT, true],
              ['nothing, goes on', null, true],
            ])('%s', async (_told, current, goesOn) => {
              await startRecommenderCheck(isRetry, name.endsWith('in use') ? EIGHT : SEVEN)

              const release = holdNextRead(SESSION, check)

              await confirmSheet()
              expect(readCalls()).toEqual(before)
              await tellCurrentPage(current)
              await release()
              await settleReads()
              expect(readCalls()).toEqual(goesOn ? [...before, SPELLS] : before)
              expect(findSheetButton('Confirm') === undefined).toBe(goesOn)

              if (!goesOn) {
                expect(document.body.textContent).toContain('Something went wrong.')
                expect(readCurrentPageId()).toBe(7)
                await confirmSheet()
                expect(readCalls()).toEqual([...before, ...SENT])
              }
            })
          })

          test('its spells wait for no read, whatever was in use before', async () => {
            await startRecommenderCheck(false)

            const release = holdNextRead(CURRENT)

            await confirmSheet()
            expect(readCalls()).toEqual(SENT)
            await release()
            await settleReads()
            expect(readCalls()).toEqual(SENT)
          })
        })

        test('a first read that failed cannot be confirmed while it is tried again', async () => {
          lobbyHarness.replies.set(CURRENT, 404)
          await openList(listEight)
          await settleReads()
          lobbyHarness.replies.clear()

          const release = holdNextRead(CURRENT)

          expect(document.querySelector('[role="status"]')?.textContent).toBe('')
          await click('Retry')
          expect(findButton('Retry')?.disabled).toBe(true)
          expect(document.querySelector('[role="status"]')?.textContent).toBe('Loading...')
          expect(readAlerts()).toEqual([])
          await release()
          expect(document.querySelector('[role="status"]')?.textContent).toBe('')
          expect(findButton('Confirm')?.disabled).toBe(false)
          expect(readCalls()).toEqual([])
        })
      })

      test('a page no longer editable is not saved again, but can be used', async () => {
        await openList()
        lobbyHarness.replies.set(SAVE_8, 403)
        lobbyHarness.transport.setState(LcuPaths.perks.pages, [SEVEN, { ...EIGHT, isEditable: false }])
        await confirmSheet()
        await settle(500)
        expect(findSheetButton('Confirm')).toBeUndefined()
        expect(document.body.textContent).toContain('Something went wrong.')
        expect(findButton('Edit Eight')).toBeUndefined()
        await click('Confirm')
        expect(readCalls()).toEqual([SAVE_8, USE])
      })

      test('told by the client, only a page changes which one it is', async () => {
        await render(() => {
          useLcuObserverSync(perksCurrentPageDescriptor, useSharedLCUTransport())

          return null
        })

        await emit(CURRENT, SEVEN)
        await emit(CURRENT, FAILURE, 500)
        await emit(CURRENT, FAILURE)
        await emit(CURRENT, FAILURE, 404)
        await emit(CURRENT, null)
        expect(readCurrentPageId()).toBe(7)
        await emit(CURRENT, EIGHT)
        expect(readCurrentPageId()).toBe(8)
      })
    })
  })
})
