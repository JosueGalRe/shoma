import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { onlineManager } from '@tanstack/solid-query'
import { describe, expect, test, vi } from 'vitest'

import { QuickPlayScreen } from '@/screens/quick-play/quick-play-screen'

import {
  changeFromPc,
  changePerkPages,
  click,
  clickInSheet,
  closeSheet,
  countPathReads,
  createPerkPage,
  createQuickPlayOption,
  createSwiftLobby,
  disposeLobbyMount,
  editQuickPlayPageAgain,
  emit,
  expectListWithError,
  findButton,
  findInSheet,
  findSheetButton,
  getActiveTransport,
  hold,
  HOW,
  interceptRequest,
  isConfirmable,
  keepPage7Saves,
  leaveAndReturnQuickPlay,
  lobbyHarness,
  openQuickPlayRunes,
  openScreen,
  pressOption,
  readAlerts,
  readCalls,
  readMainMarkedRadios,
  readScreen,
  readSentSlotPerks,
  readSlotPerkIds,
  searchAndStop,
  settle,
  setupLobbyHarness,
  STYLES,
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

describe("Swift Play's runes", () => {
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`
  const RUNES_OF_7 = [8010, 9111, 9104, 8014, 8446, 8451, 5005, 5008, 5001]
  const PAGE_7 = createPerkPage(7, RUNES_OF_7)
  const PAGE_8 = createPerkPage(8, [8021, 9111])
  const EDITED = createPerkPage(7, [8005, 9111])
  const OWN = JSON.stringify({ perkIds: [8021], perkStyle: 8000, perkSubStyle: 8400 })

  describe.each<[string, object[]]>([
    ['deleted', [PAGE_8]],
    ['with other runes', [EDITED, PAGE_8]],
  ])('a picked page %s from the PC', (_name, pages) => {
    test('stops being picked at once, and another one has to be', async () => {
      await openQuickPlayRunes('', [PAGE_7, PAGE_8])
      await pressOption('Page 7')
      expect(isConfirmable()).toBe(true)

      await changePerkPages(pages, 'by its event')
      expect(readMainMarkedRadios()).toEqual([])
      expect(isConfirmable()).toBe(false)

      await pressOption('Page 8')
      await click('Confirm')
      expect(readSentSlotPerks()).toEqual([PAGE_8.selectedPerkIds])
      expect(readScreen()).toBe('/connected/lobby')
    })

    test('is not sent when only asking again tells, nor on more taps', async () => {
      await openQuickPlayRunes('', [PAGE_7, PAGE_8])
      await pressOption('Page 7')
      await changePerkPages(pages, 'when asked again')
      await click('Confirm')
      await settle(100)
      expect(lobbyHarness.calls).toEqual([])
      expect(readAlerts()).toEqual(["Couldn't save your pick."])
      expect(readMainMarkedRadios()).toEqual([])
      expect(isConfirmable()).toBe(false)

      await pressOption('Page 8')
      await click('Confirm')
      expect(readSentSlotPerks()).toEqual([PAGE_8.selectedPerkIds])
      expect(readAlerts()).toEqual([])
    })

    test.each([LcuPaths.perks.pages, LcuPaths.matchmaking.search, LcuPaths.lobby.lobby])(
      'is not sent when it changes while %s is waited for',
      async (path) => {
        await openQuickPlayRunes('', [PAGE_7, PAGE_8])
        await pressOption('Page 7')

        const release = hold(`GET ${path}`)

        await click('Confirm')
        await emit(LcuPaths.perks.pages, pages)
        await release()
        await settle(100)
        expect(lobbyHarness.calls).toEqual([])
        expect(readMainMarkedRadios()).toEqual([])
        expect(isConfirmable()).toBe(false)
      },
    )
  })

  test('a changed page can be picked again, with its new runes', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')
    await changePerkPages([EDITED], 'when asked again')
    await click('Confirm')
    await settle(100)
    expect(lobbyHarness.calls).toEqual([])
    await pressOption('Page 7')
    await click('Confirm')
    expect(readSentSlotPerks()).toEqual([EDITED.selectedPerkIds])
  })

  test('what else changes in the pages stops nothing', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    await click('Confirm')
    await emit(LcuPaths.perks.pages, [PAGE_8, { ...PAGE_7, isActive: false, name: 'Page 7b' }])
    await release()
    expect(readSentSlotPerks()).toEqual([RUNES_OF_7])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test('pages the client does not tell now are not sent, and can be tried again', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')
    lobbyHarness.replies.set(LcuPaths.perks.pages, 500)
    await click('Confirm')
    expect(lobbyHarness.calls).toEqual([])
    expect(readAlerts()).toHaveLength(1)

    lobbyHarness.replies.clear()
    await click('Confirm')
    expect(readSentSlotPerks()).toEqual([RUNES_OF_7])
  })

  test('a failure told of the pages leaves them there, and none at all takes them away', async () => {
    await openQuickPlayRunes('', [PAGE_7, PAGE_8])
    await pressOption('Page 7')
    await emit(LcuPaths.perks.pages, { httpStatus: 500 }, 500)
    await emit(LcuPaths.perks.pages, { httpStatus: 500 })
    expect(readMainMarkedRadios()).toEqual(['Page 7'])
    await emit(LcuPaths.perks.pages, [])
    expect(document.querySelectorAll('main input[type="radio"]')).toHaveLength(0)
  })

  test.each([[[]], [[0]], [[-3]]])('without a keystone (%j) are nothing to confirm, but can be edited', async (perkIds) => {
    const empty = createPerkPage(7, perkIds)

    // The option has the same ones, first as the page's, then as no page's
    await openQuickPlayRunes(JSON.stringify({ perkIds, perkStyle: 8000, perkSubStyle: 8400 }), [empty, PAGE_8])
    expect(isConfirmable()).toBe(false)
    expect(findButton('Edit Page 7')).toBeDefined()

    await emit(LcuPaths.perks.pages, [PAGE_8])
    expect(readMainMarkedRadios()).toEqual([])
    expect(isConfirmable()).toBe(false)

    await emit(LcuPaths.perks.pages, [empty, PAGE_8])
    await pressOption('Page 8')
    expect(isConfirmable()).toBe(true)
    await pressOption('Page 7')
    expect(isConfirmable()).toBe(false)
    expect(lobbyHarness.calls).toEqual([])
  })

  test('there is nothing to confirm without pages', async () => {
    await openQuickPlayRunes('', [])
    expect(isConfirmable()).toBe(false)
  })

  test("the option's own, without pages, can stay", async () => {
    await openQuickPlayRunes(OWN, [])
    expect(readMainMarkedRadios()).toHaveLength(1)
    await click('Confirm')
    expect(lobbyHarness.calls).toEqual([])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test("the option's own, picked again, are the page the PC makes of them", async () => {
    await openQuickPlayRunes(OWN, [PAGE_7])

    const [own] = readMainMarkedRadios()

    await pressOption('Page 7')
    await pressOption(own ?? '')
    expect(readMainMarkedRadios()).toEqual([own])

    await emit(LcuPaths.perks.pages, [PAGE_7, createPerkPage(8, [8021])])
    expect(readMainMarkedRadios()).toEqual(['Page 8'])
    await click('Confirm')
    expect(lobbyHarness.calls).toEqual([])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test.each(HOW)('another champion without runes, heard of %s, waits for a new pick', async (how) => {
    await openQuickPlayRunes(OWN, [PAGE_7])
    await pressOption('Page 7')
    await changeFromPc(createQuickPlayOption('', 99), how)

    if (how === 'when asked again') {
      await click('Confirm')
      await settle(100)
    }

    expect(isConfirmable()).toBe(false)
    // A tap on it does nothing
    findButton('Confirm')?.click()
    await settle(100)
    expect(lobbyHarness.calls).toEqual([])
    expect(readScreen()).not.toBe('/connected/lobby')

    await pressOption('Page 7')
    await click('Confirm')

    expect(lobbyHarness.calls).toEqual([
      {
        body: [expect.objectContaining({ championId: 99, perks: expect.stringContaining('8010') }), expect.anything()],
        path: SLOTS,
      },
    ])

    expect(readScreen()).toBe('/connected/lobby')
  })

  describe('edited here', () => {
    const SAVE = `PUT ${LcuPaths.perks.page(7)}`

    async function openEditor(perks: string): Promise<void> {
      lobbyHarness.transport.setState(LcuPaths.perks.styles, STYLES)
      await openQuickPlayRunes(perks, [PAGE_7, PAGE_8])
    }

    const EDITED_RUNES = [...RUNES_OF_7.slice(0, -1), 5011]
    const KEPT = createPerkPage(7, EDITED_RUNES)
    const OWN_PAGE = JSON.stringify({ perkIds: RUNES_OF_7, perkStyle: 8000, perkSubStyle: 8400 })

    // Page 7 with another shard, not saved yet
    async function editShard(perks: string = OWN): Promise<void> {
      await openEditor(perks)

      if (perks === OWN) {
        await pressOption('Page 7')
      }

      await click('Edit Page 7')
      findInSheet('5011')?.click()
      flush()
      await settle()
    }

    function keepPage(): void {
      keepPage7Saves((page) => {
        return [page, PAGE_8]
      })
    }

    test.each([
      ["the option's own page", OWN_PAGE],
      ['another one', OWN],
    ])('%s goes on the option once saved', async (_name, perks) => {
      await editShard(perks)
      keepPage()
      await clickInSheet('Confirm')
      await settle(500)

      expect(
        lobbyHarness.calls.map(({ path }) => {
          return path
        }),
      ).toEqual([SAVE, SLOTS])

      expect(lobbyHarness.calls[0]?.body).toEqual(KEPT)
      expect(readSlotPerkIds(lobbyHarness.calls[1]?.body)).toEqual(EDITED_RUNES)
      expect(findSheetButton('Confirm')).toBeUndefined()
      expect(readAlerts()).toEqual([])
      expect(readMainMarkedRadios()).toEqual(['Page 7'])
    })

    test.each<[string, object[]]>([
      ['changed', [EDITED, PAGE_8]],
      ['deleted', [PAGE_8]],
      ['made read-only', [{ ...PAGE_7, isEditable: false }, PAGE_8]],
    ])('is not written over a page %s from the PC with the sheet open', async (_name, pages) => {
      for (const how of HOW) {
        await editShard()
        await changePerkPages(pages, how)
        await clickInSheet('Confirm')
        await settle(500)
        expect(lobbyHarness.calls).toEqual([])
        expectListWithError()
        expect(readMainMarkedRadios()).toEqual([])
        expect(isConfirmable()).toBe(false)
        disposeLobbyMount()
      }
    })

    test.each([true, false])(
      'saved, but with the pages not told again, only sends the option on the next try (event: %s)',
      async (isTold) => {
        await editShard()

        let isUnread = false

        interceptRequest(async (next, { body, method, path }) => {
          const answer = await next(path, method, body)

          if (path === LcuPaths.perks.page(7)) {
            isUnread = true

            if (isTold) {
              lobbyHarness.transport.emitUpdate(LcuPaths.perks.pages, [body, PAGE_8])
            } else {
              lobbyHarness.transport.setState(LcuPaths.perks.pages, [body, PAGE_8])
            }
          }

          return isUnread && path === LcuPaths.perks.pages ? { content: { httpStatus: 500 }, status: 500 } : answer
        })

        await clickInSheet('Confirm')
        await settle(500)
        expect(readCalls()).toEqual([SAVE])
        expectListWithError()
        expect(document.querySelectorAll('main input[type="radio"]').length).toBeGreaterThan(1)

        isUnread = false

        if (!isTold) {
          // From the list it had: the client's own comes with it
          await pressOption('Page 7')
          await click('Confirm')
          await settle(100)
          expect(readCalls()).toEqual([SAVE])
          await pressOption('Page 7')
        }

        await click('Confirm')
        await settle(100)
        expect(readCalls()).toEqual([SAVE, SLOTS])

        expect(lobbyHarness.calls[1]?.body).toEqual([
          expect.objectContaining({ perks: expect.stringContaining('5011') }),
          expect.anything(),
        ])
      },
    )

    test('changed from the PC once saved, is not saved again nor put on the option without picking it again', async () => {
      await editShard()
      keepPage()

      // Reads of the search: the one before the page is saved, then the one before the option is
      const count = lobbyHarness.reads.get(LcuPaths.matchmaking.search) ?? 0
      const release = hold(`GET ${LcuPaths.matchmaking.search} #${count + 2}`)

      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE])
      await emit(LcuPaths.perks.pages, [EDITED, PAGE_8])
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE])
      expectListWithError()
      expect(readMainMarkedRadios()).toEqual([])
      expect(isConfirmable()).toBe(false)

      await pressOption('Page 7')
      await click('Confirm')
      expect(readCalls()).toEqual([SAVE, SLOTS])

      expect(lobbyHarness.calls[1]?.body).toEqual([
        expect.objectContaining({ perks: expect.stringContaining('8005') }),
        expect.anything(),
      ])
    })

    test('changed and changed back from the PC once saved, is a change all the same', async () => {
      await editShard()
      keepPage()

      const count = lobbyHarness.reads.get(LcuPaths.matchmaking.search) ?? 0
      const release = hold(`GET ${LcuPaths.matchmaking.search} #${count + 2}`)

      await clickInSheet('Confirm')
      await settle(100)
      await emit(LcuPaths.perks.pages, [PAGE_7, PAGE_8])
      await emit(LcuPaths.perks.pages, [KEPT, PAGE_8])
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE])
      expectListWithError()
      expect(readMainMarkedRadios()).toEqual([])
      expect(isConfirmable()).toBe(false)
    })

    test('renamed from the PC with the sheet open, keeps its new name', async () => {
      await editShard()
      keepPage()
      await emit(LcuPaths.perks.pages, [{ ...PAGE_7, name: 'Page 7b' }, PAGE_8])
      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      expect(lobbyHarness.calls[0]?.body).toEqual({ ...KEPT, name: 'Page 7b' })
    })

    test('saved with no event of it before the answer, still goes on the option', async () => {
      await editShard()

      interceptRequest(async (next, { body, method, path }) => {
        const answer = await next(path, method, body)

        if (method === 'PUT' && path === LcuPaths.perks.page(7)) {
          lobbyHarness.transport.setState(LcuPaths.perks.pages, [body, PAGE_8])
        }

        return answer
      })

      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE, SLOTS])
    })

    test('saved, but not taken by the option, only sends the option on the next try', async () => {
      await editShard()
      keepPage()
      lobbyHarness.replies.set(SLOTS, 500)
      await clickInSheet('Confirm')
      await settle(500)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      expectListWithError()
      expect(readMainMarkedRadios()).toEqual(['Page 7'])

      lobbyHarness.replies.clear()
      await click('Confirm')
      expect(readCalls()).toEqual([SAVE, SLOTS, SLOTS])
      expect(readScreen()).toBe('/connected/lobby')
    })

    test('not taken by the client, stays in its sheet, which says so and can try again', async () => {
      await editShard()
      keepPage()
      lobbyHarness.replies.set(SAVE, 500)
      lobbyHarness.transport.setState(LcuPaths.perks.pages, [PAGE_7, PAGE_8])

      // What it rejects it doesn't keep
      interceptRequest(async (next, { body, method, path }) => {
        const answer = await next(path, method, body)

        if (answer.status === 500) {
          lobbyHarness.transport.setState(LcuPaths.perks.pages, [PAGE_7, PAGE_8])
        }

        return answer
      })

      await clickInSheet('Confirm')
      expect(readCalls()).toEqual([SAVE])
      expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toBe("Couldn't save your pick.")

      lobbyHarness.replies.clear()
      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE, SAVE, SLOTS])
      expect(lobbyHarness.calls[1]?.body).toEqual(KEPT)
    })

    test('two taps send each thing once, in the same instant and while it is on its way', async () => {
      await editShard()
      keepPage()

      const count = lobbyHarness.reads.get(LcuPaths.matchmaking.search) ?? 0
      const release = hold(`GET ${LcuPaths.matchmaking.search} #${count + 2}`)
      const confirm = findSheetButton('Confirm')

      confirm?.click()
      confirm?.click()
      flush()
      await settle(100)
      expect(readCalls()).toEqual([SAVE])

      // Its sheet stays, and says it's on its way, until the option has it too
      await settle(500)
      expect(findSheetButton('Confirm')?.disabled).toBe(true)
      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      expect(findSheetButton('Confirm')).toBeUndefined()
    })

    // Full, so its editor can confirm it
    const FULL_8 = createPerkPage(8, RUNES_OF_7)

    // Where it's left waiting, and what had left by then
    const PAGES = `GET ${LcuPaths.perks.pages}`
    const STAGES: [string, () => string, string[]][] = [
      [
        'the pages are read',
        () => {
          return `${PAGES} #${countPathReads(LcuPaths.perks.pages) + 1}`
        },
        [],
      ],
      [
        'the search is read',
        () => {
          return `GET ${LcuPaths.matchmaking.search} #${countPathReads(LcuPaths.matchmaking.search) + 1}`
        },
        [],
      ],
      [
        'the lobby is read',
        () => {
          return `GET ${LcuPaths.lobby.lobby} #${countPathReads(LcuPaths.lobby.lobby) + 1}`
        },
        [],
      ],
      [
        'the page is saved',
        () => {
          return SAVE
        },
        [SAVE],
      ],
      [
        'the pages are read after the save',
        () => {
          return `${PAGES} #${countPathReads(LcuPaths.perks.pages) + 2}`
        },
        [SAVE],
      ],
      [
        'the pages are read for the option',
        () => {
          return `${PAGES} #${countPathReads(LcuPaths.perks.pages) + 3}`
        },
        [SAVE],
      ],
      [
        'the lobby is read for the option',
        () => {
          return `GET ${LcuPaths.lobby.lobby} #${countPathReads(LcuPaths.lobby.lobby) + 2}`
        },
        [SAVE],
      ],
      [
        'the option is saved',
        () => {
          return SLOTS
        },
        [SAVE, SLOTS],
      ],
    ]

    describe.each(STAGES)('left while %s', (_name, readHeld, sent) => {
      test.each([200, 500])('sends nothing else and leaves the next pick alone (%i)', async (status) => {
        await editShard()
        keepPage()

        const held = readHeld()
        const release = hold(held)

        if (held.startsWith('PUT')) {
          lobbyHarness.replies.set(held, status)
        }

        await clickInSheet('Confirm')
        await settle(100)
        expect(readCalls()).toEqual(sent)
        await closeSheet()
        await pressOption('Page 8')
        await release()
        await settle(500)
        expect(readCalls()).toEqual(sent)
        expect(readMainMarkedRadios()).toEqual(['Page 8'])
        expect(readAlerts()).toEqual([])
        expect(readScreen()).not.toBe('/connected/lobby')

        // And the next one goes, once
        lobbyHarness.replies.clear()
        await click('Confirm')
        await settle(100)
        expect(readCalls()).toEqual([...sent, SLOTS])
        expect(readSlotPerkIds(lobbyHarness.calls.at(-1)?.body)).toEqual(PAGE_8.selectedPerkIds)
        expect(readScreen()).toBe('/connected/lobby')
      })

      test('sends nothing else from the lobby, nor twice from the screen opened again', async () => {
        await editShard()
        keepPage()

        const release = hold(readHeld())

        await clickInSheet('Confirm')
        await settle(100)
        await lobbyHarness.goTo('/connected/lobby')
        expect(readScreen()).toBe('/connected/lobby')
        await lobbyHarness.goTo('/connected/quick-play?option=0&part=rune&slot=first')
        await editQuickPlayPageAgain('Page 7')
        // Not while the other is on its way
        findSheetButton('Confirm')?.click()
        findSheetButton('Confirm')?.click()
        await settle(100)
        expect(readCalls()).toEqual(sent)
        await release()
        await settle(500)
        expect(readCalls()).toEqual(sent)
        expect(findSheetButton('Confirm')).toBeDefined()
        expect(readAlerts()).toEqual([])
      })
    })

    test.each([200, 500])('left with the option on its way, leaves the next editor alone (%i)', async (status) => {
      await editShard()
      await emit(LcuPaths.perks.pages, [PAGE_7, FULL_8])

      keepPage7Saves((page) => {
        return [page, FULL_8]
      })

      lobbyHarness.replies.set(SLOTS, status)

      const release = hold(SLOTS)

      await clickInSheet('Confirm')
      await settle(100)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      await closeSheet()
      await editQuickPlayPageAgain('Page 8')

      if (status === 200) {
        // The options as they were sent
        await emit(LcuPaths.lobby.lobby, {
          ...createSwiftLobby({ playerSlots: lobbyHarness.calls.at(-1)?.body }),
          partyId: 'A',
        })
      }

      await release()
      await settle(500)
      expect(readCalls()).toEqual([SAVE, SLOTS])
      expect(readAlerts()).toEqual([])
      expect(findInSheet('5011')?.getAttribute('aria-pressed')).toBe('true')
      expect(findSheetButton('Confirm')?.disabled).toBe(false)
    })

    test.each<[string, string, object[]]>([
      ['an old answer after its event', LcuPaths.perks.pages, []],
      ['its event after an old answer', LcuPaths.matchmaking.search, []],
    ])('a name the PC changes meanwhile is not taken back: %s', async (_name, path) => {
      await editShard()
      keepPage()

      const release = hold(`GET ${path} #${countPathReads(path) + 1}`)

      await clickInSheet('Confirm')
      await settle(100)
      await emit(LcuPaths.perks.pages, [{ ...PAGE_7, name: 'PC name' }, PAGE_8])
      await release()
      await settle(100)

      expect(
        lobbyHarness.calls.filter(({ body }) => {
          return JSON.stringify(body).includes('Page 7')
        }),
      ).toEqual([])

      if (lobbyHarness.calls.length === 0) {
        expect(document.querySelectorAll('[role="dialog"] [role="alert"]')).toHaveLength(1)
        await clickInSheet('Confirm')
        await settle(100)
      }

      expect(readCalls()).toEqual([SAVE, SLOTS])
      expect(lobbyHarness.calls[0]?.body).toEqual({ ...KEPT, name: 'PC name' })
    })

    test.each([
      ['before the page is saved', 1, []],
      ['before the option is', 2, [SAVE]],
    ])('a search started and stopped %s stops the rest', async (_name, read, sent) => {
      await editShard()
      keepPage()

      const count = lobbyHarness.reads.get(LcuPaths.lobby.lobby) ?? 0
      const release = hold(`GET ${LcuPaths.lobby.lobby} #${count + read}`)

      await clickInSheet('Confirm')
      await settle(100)
      await searchAndStop()
      await release()
      await settle(100)
      expect(readCalls()).toEqual(sent)
    })

    test('a search started and stopped while the page is being saved stops the option', async () => {
      await editShard()
      keepPage()

      const release = hold(SAVE)

      await clickInSheet('Confirm')
      await searchAndStop()
      await release()
      await settle(100)
      expect(readCalls()).toEqual([SAVE])
    })
  })

  describe.each([
    ['a search started and stopped', searchAndStop],
    ['another lobby and back', leaveAndReturnQuickPlay],
  ])('%s after the tap', (_name, change) => {
    test.each([LcuPaths.perks.pages, LcuPaths.matchmaking.search, LcuPaths.gameQueues.queues, LcuPaths.lobby.lobby])(
      'sends no page, while %s is waited for',
      async (path) => {
        // Asked for once, as the screen opens
        const releaseCatalog = path === LcuPaths.gameQueues.queues ? hold(`GET ${path}`) : undefined

        await openQuickPlayRunes('', [PAGE_7])
        await pressOption('Page 7')

        const release = releaseCatalog ?? hold(`GET ${path}`)

        await click('Confirm')
        await change()
        await release()
        await settle(100)
        expect(lobbyHarness.calls).toEqual([])
      },
    )

    test('sends no champion, while its last runes are waited for', async () => {
      lobbyHarness.transport.setState(LcuPaths.champions.queueChampionsMinimal(9, 480), [
        { id: 1, name: 'Annie', ownership: { owned: true } },
      ])

      lobbyHarness.transport.setState(LcuPaths.lobby.lobby, createQuickPlayOption(''))
      await openScreen(QuickPlayScreen, '/connected/quick-play?option=0&part=champion&slot=first')
      await pressOption('Annie')

      const release = hold(`GET ${LcuPaths.perks.quickPlaySelection(1, 'MIDDLE')}`)

      await click('Confirm')
      await change()
      await release()
      await settle(100)
      expect(lobbyHarness.calls).toEqual([])
    })
  })

  test('leaves as it is checked, or not at all, with the phone offline', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    try {
      await click('Confirm')
      onlineManager.setOnline(false)
      await release()
      expect(readCalls()).toEqual([SLOTS])
    } finally {
      onlineManager.setOnline(true)
    }
  })

  test('two taps in the same instant send a page once', async () => {
    await openQuickPlayRunes('', [PAGE_7])
    await pressOption('Page 7')

    const confirm = findButton('Confirm')

    confirm?.click()
    confirm?.click()
    flush()
    await settle(100)
    expect(readCalls()).toEqual([SLOTS])
  })
})
