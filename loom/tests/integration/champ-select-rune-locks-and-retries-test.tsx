import { flush } from 'solid-js'

import { LcuPaths, MobileOpcode } from '@shoma/protocol-contract'
import { describe, expect, test } from 'vitest'

import { champSelectSessionDescriptor } from '@/core/lcu/queries'
import { LcuTransport, pathToObservePattern } from '@/core/relay/lcu-transport'

import {
  ARAM,
  beforeRender,
  click,
  find,
  isChecked,
  isDisabled,
  RADIO,
  readTabs,
  readText,
  settle,
  setupChampSelectCosmeticsHarness,
  SHEET,
  SPELLS,
} from '../helpers/champ-select-cosmetics-harness'

const h = setupChampSelectCosmeticsHarness()

function runeStyle(id: number, other: number, base: number) {
  return {
    allowedSubStyles: [other],
    defaultSubStyle: other,
    iconPath: `/${id}.png`,
    id,
    name: `Style ${id}`,
    slots: [
      { perks: [base + 1, base + 5], type: 'kKeyStone' },
      ...[2, 3, 4].map((offset) => {
        return { perks: [base + offset], type: 'kMixedRegularSplashable' }
      }),
      ...[301, 302, 303].map((shard) => {
        return { perks: [shard], type: 'kStatMod' }
      }),
    ],
  }
}

describe('rune phase locks and activation retries', () => {
  const { perks, champSelect } = LcuPaths
  const { queryKey } = champSelectSessionDescriptor
  const original = [101, 102, 103, 104, 202, 203, 301, 302, 303]
  const changed = [105, ...original.slice(1)]
  const page = {
    id: 2,
    isActive: false,
    isEditable: true,
    name: 'Page 2',
    order: 2,
    primaryStyleId: 8000,
    selectedPerkIds: original,
    subStyleId: 8100,
  }
  const expected = [
    { body: { ...page, selectedPerkIds: changed }, path: `PUT ${perks.page(2)}` },
    { body: 2, path: `PUT ${perks.currentPage}` },
    { body: { spell1Id: 4, spell2Id: 7 }, path: `PATCH ${champSelect.mySelection}` },
  ]

  async function openPage(editor: boolean) {
    h.world.request('POST', perks.pages, { ...page, isActive: true, name: 'Page 1', order: 1 })
    h.world.request('POST', perks.pages, page)
    h.world.request('PUT', perks.currentPage, 1)
    h.replies.set(perks.styles, { content: [runeStyle(8000, 8100, 100), runeStyle(8100, 8000, 200)], status: 200 })

    h.replies.set(perks.perks, {
      content: [...original, 105, 201, 204, 205].map((id) => {
        return { iconPath: `/${id}.png`, id, name: `Perk ${id}` }
      }),
      status: 200,
    })

    h.replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
    await h.open('finalization', ARAM)

    const session = champSelectSessionDescriptor.parse(h.readSession())
    const champion = session?.myTeam?.find(({ cellId }) => {
      return cellId === session.localPlayerCellId
    })?.championId

    if (!champion) {
      throw new Error('Expected a locked champion')
    }

    h.replies.set(perks.recommendedPages(champion, 'NONE', 12), {
      content: [
        {
          keystone: { id: 105, recommendationDescriptor: 'Suggestion' },
          perks: changed.map((id) => {
            return { id }
          }),
          primaryPerkStyleId: 8000,
          secondaryPerkStyleId: 8100,
          summonerSpellIds: [4, 7],
        },
      ],
      status: 200,
    })

    await click('Rune', '[role="tab"]')
    await click('Page 2')
    await click(editor ? 'Edit Page 2' : 'Recommender')

    if (editor) {
      await click('Perk 105', `${SHEET} button`)
    }

    return h.readSession()
  }

  function deliverSession(content: unknown, path: string = champSelect.session) {
    h.emitTransportUpdate?.(path, content, 200)
  }

  const windows = [
    ['save recommendation', 0],
    ['activate recommendation', 1],
    ['apply spells', 2],
    ['activate edit', 1],
  ] as const

  for (const [step, sent] of windows) {
    const editor = step === 'activate edit'
    const path = editor ? perks.pages : champSelect.session
    const key = `GET ${path}`
    const total = editor ? 2 : 3

    const sources = ['control', 'update', 'rendered']

    if (!editor) {
      sources.push('read')
    }

    test.each(sources)(`${step}: %s`, async (source) => {
      const session = await openPage(editor)
      const blocked = { ...session, timer: { ...Object(session.timer), phase: 'GAME_STARTING' } }
      const confirm = find('Confirm', `${SHEET} button`)
      const first = h.reads.get(path) ?? 0
      const prior = editor ? 0 : sent
      let held = Promise.withResolvers<void>()
      const answer = source === 'read' ? blocked : session

      h.holds.set(key, held.promise)

      if (!editor) {
        h.replies.set(path, { content: prior === 0 ? answer : session, status: 200 })
      }

      await click('Confirm', `${SHEET} button`)

      for (let i = 1; i <= prior; i += 1) {
        expect(h.reads.get(path)).toBe(first + i)
        expect(h.writes).toEqual(expected.slice(0, i - 1))

        if (i === prior) {
          h.replies.set(path, { content: answer, status: 200 })
        }

        held.resolve()
        held = Promise.withResolvers<void>()
        h.holds.set(key, held.promise)
        await settle()
      }

      expect(h.reads.get(path)).toBe(first + prior + 1)
      expect(h.writes).toEqual(expected.slice(0, sent))
      expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })

      if (source === 'rendered') {
        await h.say(champSelect.session, blocked)
        expect(readTabs()).toEqual([])
      }

      // Release the same response on either side of unmount.
      if (source === 'update') {
        deliverSession(blocked)
        expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'GAME_STARTING' } })
      }

      expect(confirm?.isConnected).toBe(source !== 'rendered')
      h.holds.delete(key)
      held.resolve()
      flush()

      await settle()
      expect(h.writes).toEqual(expected.slice(0, source === 'control' ? total : sent))

      if (source === 'read') {
        expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
        expect(readText()).toContain('Something went wrong.')
      }
    })
  }

  describe('retrying activation from the rune list', () => {
    const { session: path } = champSelect
    const saved = expected.slice(0, 1)
    const activated = expected.slice(0, 2)

    async function saveBeforeLock(phase: string, recoverWhileSaving = false) {
      const session = await openPage(true)
      const pages = Promise.withResolvers<void>()
      const stale = Promise.withResolvers<void>()
      const before = h.reads.get(perks.pages) ?? 0
      const first = h.reads.get(path) ?? 0

      h.holds.set(`GET ${perks.pages}`, pages.promise)
      await click('Confirm', `${SHEET} button`)
      expect(h.writes).toEqual(saved)
      expect(h.reads.get(perks.pages)).toBe(before + 1)
      h.holds.set(`GET ${path}`, stale.promise)

      const pending = h.queryClient.invalidateQueries({ exact: true, queryKey })

      expect(h.reads.get(path)).toBe(first + 1)

      // The transport captured FINALIZATION before the update. Only that old read can answer now.
      await beforeRender(async () => {
        const blocked = { ...session, allowSubsetChampionPicks: phase === 'BAN_PICK', timer: { phase } }

        h.replies.set(path, { content: blocked, status: 200 })
        deliverSession(blocked)

        expect(h.queryClient.getQueryData(queryKey)).toMatchObject({
          allowSubsetChampionPicks: phase === 'BAN_PICK',
          timer: { phase },
        })

        stale.resolve()
        await pending
        expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
        expect(find('Confirm', `${SHEET} button`)?.isConnected).toBe(true)

        if (recoverWhileSaving) {
          deliverSession(session)
        }

        h.holds.clear()
        pages.resolve()
      })

      await settle(400)
      expect(h.writes).toEqual(saved)
      expect(h.reads.get(path)).toBe(first + 1)
      expect(readText()).toContain('Something went wrong.')
      expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
      expect(find('Rune', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
      expect(isChecked('Page 2', RADIO)).toBe(true)
      expect(isDisabled('Confirm')).toBe(false)

      return { first, session }
    }

    for (const phase of ['BAN_PICK', 'GAME_STARTING']) {
      test(`${phase}: an older read cannot authorize a second tap`, async () => {
        const { first, session } = await saveBeforeLock(phase)

        await click('Confirm')
        expect(h.reads.get(path)).toBe(first + 1)
        expect(h.writes).toEqual(saved)
        await h.say(path, session)
        expect(h.writes).toEqual(saved)
        await click('Confirm')
        expect(h.writes).toEqual(activated)
      })

      test(`${phase}: a new read can authorize another tap`, async () => {
        const { first, session } = await saveBeforeLock(phase)

        h.replies.set(path, { content: session, status: 200 })
        await h.queryClient.invalidateQueries({ exact: true, queryKey })
        await settle()
        expect(h.reads.get(path)).toBe(first + 2)
        expect(h.writes).toEqual(saved)
        await click('Confirm')
        expect(h.writes).toEqual(activated)
      })
    }

    test('starting a fresh read does not authorize a tap before its answer', async () => {
      const { first, session } = await saveBeforeLock('GAME_STARTING')
      const fresh = Promise.withResolvers<void>()

      h.holds.set(`GET ${path}`, fresh.promise)
      h.replies.set(path, { content: session, status: 200 })

      const pending = h.queryClient.invalidateQueries({ exact: true, queryKey })

      expect(h.reads.get(path)).toBe(first + 2)
      await click('Confirm')
      expect(h.writes).toEqual(saved)
      h.holds.delete(`GET ${path}`)
      fresh.resolve()
      await pending
      await settle()
      expect(h.writes).toEqual(saved)
      await click('Confirm')
      expect(h.writes).toEqual(activated)
    })

    test('recovery while saving only permits the next attempt', async () => {
      await saveBeforeLock('GAME_STARTING', true)
      await click('Confirm')
      expect(h.writes).toEqual(activated)
    })

    test('a missing phase cannot lift a known lock, even after switching tabs', async () => {
      const { first, session } = await saveBeforeLock('BAN_PICK')

      await h.say(path, { ...session, timer: {} })
      await click('Picks', '[role="tab"]')
      await click('Rune', '[role="tab"]')
      await click('Page 2')
      await click('Confirm')
      expect(h.reads.get(path)).toBe(first + 1)
      expect(h.writes).toEqual(saved)
      await h.say(path, session)
      await click('Confirm')
      expect(h.writes).toEqual(activated)
    })

    test('replacing an outstanding read after the lock also permits a new tap', async () => {
      const { first, session } = await saveBeforeLock('GAME_STARTING')
      const held = Promise.withResolvers<void>()
      const key = `GET ${path}`

      h.holds.set(key, held.promise)
      h.replies.set(path, { content: session, status: 200 })

      const pending = h.queryClient.invalidateQueries({ exact: true, queryKey })

      expect(h.reads.get(path)).toBe(first + 2)

      await beforeRender(async () => {
        deliverSession({ ...session, timer: { phase: 'GAME_STARTING' } })
        h.holds.delete(key)
        await h.queryClient.invalidateQueries({ exact: true, queryKey })
        held.resolve()
        await pending
      })

      await settle()
      expect(h.reads.get(path)).toBe(first + 3)
      expect(h.writes).toEqual(saved)
      await click('Confirm')
      expect(h.writes).toEqual(activated)
    })

    test('an ordinary retry after a failed activation only activates the saved page', async () => {
      await openPage(true)

      const before = h.reads.get(path)
      const key = `PUT ${perks.currentPage}`

      h.replies.set(key, { content: null, status: 500 })
      await click('Confirm', `${SHEET} button`)
      await settle(400)
      expect(h.writes).toEqual(activated)
      h.replies.delete(key)
      await click('Confirm')
      expect(h.writes).toEqual([...activated, expected[1]])
      expect(h.reads.get(path)).toBe(before)
    })

    test.each(['game', 'player'])('a recommendation for another %s cannot reopen the list', async (change) => {
      const session = await openPage(false)
      const parsed = champSelectSessionDescriptor.parse(session)
      const team = parsed?.myTeam.map((member) => {
        return member.cellId === parsed.localPlayerCellId ? { ...member, puuid: 'sim-other', summonerId: 43 } : member
      })
      const other = change === 'game' ? { gameId: 99 } : { myTeam: team }

      h.replies.set(path, { content: { ...session, timer: { phase: 'GAME_STARTING' } }, status: 200 })
      await click('Confirm', `${SHEET} button`)
      h.replies.set(path, { content: { ...session, ...other }, status: 200 })
      await click('Confirm', `${SHEET} button`)
      expect(h.writes).toEqual([])
      await click('Back', `${SHEET} button`)
      await settle(400)
      await click('Confirm')
      expect(h.writes).toEqual([])
      await h.say(path, session)
      expect(h.writes).toEqual([])
      await click('Confirm')
      expect(h.writes).toEqual([expected[1]])
    })

    test('a lock from the recommender read also applies to the list until a fresh recommendation', async () => {
      const session = await openPage(false)

      h.replies.set(path, { content: { ...session, timer: { phase: 'GAME_STARTING' } }, status: 200 })
      await click('Confirm', `${SHEET} button`)
      expect(h.writes).toEqual([])
      await click('Back', `${SHEET} button`)
      await settle(400)
      await click('Confirm')
      expect(h.writes).toEqual([])
      h.replies.delete(path)
      await click('Recommender')
      await click('Confirm', `${SHEET} button`)
      expect(h.writes).toEqual(expected)
    })

    // Exercise the real subscription and snapshot ordering. Only the relay and the client data are synthetic.
    async function blockRecommendation(phase: string, heldRead: 2 | 4) {
      const order: string[] = []
      let receive: (payload: string) => void
      let reply: string | undefined

      h.setActiveTransport(
        new LcuTransport({
          isConnected: true,
          onClose: () => {
            return () => {}
          },
          onData: (listener) => {
            receive = listener

            return () => {}
          },
          onOpen: () => {
            return () => {}
          },
          send: async (payload) => {
            const frame: unknown = JSON.parse(payload)

            if (!Array.isArray(frame)) {
              throw new Error('Expected a relay frame')
            }

            const [opcode, id, resource, method, body]: unknown[] = frame

            if (opcode === MobileOpcode.SUBSCRIBE && id === pathToObservePattern(path)) {
              order.push('subscribe')
            }

            if (opcode !== MobileOpcode.REQUEST || typeof resource !== 'string' || typeof method !== 'string') {
              return
            }

            if (method !== 'GET') {
              h.writes.push({ body, path: `${method} ${resource}` })
            }

            const answer = h.replies.get(resource) ?? h.world.request(method, resource, body)
            const response = JSON.stringify([MobileOpcode.RESPONSE, id, answer.status, answer.content])

            if (resource === path && method === 'GET') {
              const count = (h.reads.get(path) ?? 0) + 1

              order.push('GET')
              h.reads.set(path, count)

              if (count === heldRead) {
                reply = response

                return
              }
            }

            receive(response)
          },
        }),
      )

      const session = await openPage(false)
      const blocked = { ...session, allowSubsetChampionPicks: phase === 'BAN_PICK', timer: { phase } }

      expect(session).toMatchObject({ timer: { phase: 'FINALIZATION' } })
      expect(order).toEqual(['GET', 'subscribe', 'GET'])
      h.replies.set(path, { content: blocked, status: 200 })
      await click('Confirm', `${SHEET} button`)
      expect(h.reads.get(path)).toBe(3)
      expect(h.writes).toEqual([])
      expect(readText()).toContain('Something went wrong.')

      return {
        release: async () => {
          if (!reply) {
            throw new Error('No held session response')
          }

          const frame = reply

          receive(frame)
          flush()

          await settle()
        },
        update: async () => {
          const count = h.queryClient.getQueryState(queryKey)?.dataUpdateCount ?? 0

          h.replies.set(path, { content: session, status: 200 })
          receive(JSON.stringify([MobileOpcode.UPDATE, path, 200, session]))
          flush()

          await settle()
          expect(h.queryClient.getQueryState(queryKey)?.dataUpdateCount).toBe(count + 1)
        },
      }
    }

    async function confirmFromList(count: number) {
      await click('Back', `${SHEET} button`)
      await settle(400)
      expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
      expect(isChecked('Page 2', RADIO)).toBe(true)
      expect(isDisabled('Confirm')).toBe(false)
      expect(h.writes).toEqual([])
      await click('Confirm')
      expect(h.reads.get(path)).toBe(count)
    }

    describe('rune response order', () => {
      for (const phase of ['BAN_PICK', 'GAME_STARTING']) {
        test(`${phase}: a late recommender lock cannot override a newer update`, async () => {
          const wire = await blockRecommendation(phase, 4)

          await click('Confirm', `${SHEET} button`)
          expect(h.reads.get(path)).toBe(4)
          expect(h.writes).toEqual([])
          await wire.update()
          expect(h.writes).toEqual([])
          await wire.release()
          await confirmFromList(4)
          expect(h.writes).toEqual([expected[1]])
        })

        test(`${phase}: an initial snapshot cannot lift a later recommender lock`, async () => {
          const wire = await blockRecommendation(phase, 2)
          const version = h.queryClient.getQueryState(queryKey)?.dataUpdateCount

          expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
          await wire.release()
          expect(h.queryClient.getQueryState(queryKey)?.dataUpdateCount).toBe(version)
          expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
          await confirmFromList(3)
          expect(h.writes).toEqual([])
          await wire.update()
          expect(h.writes).toEqual([])
          await click('Confirm')
          expect(h.writes).toEqual([expected[1]])
        })
      }

      test('a real update supersedes the pending snapshot and allows a new tap', async () => {
        const wire = await blockRecommendation('GAME_STARTING', 2)

        await wire.update()

        const updated = h.queryClient.getQueryState(queryKey)?.dataUpdateCount

        await wire.release()
        expect(h.queryClient.getQueryState(queryKey)?.dataUpdateCount).toBe(updated)
        await confirmFromList(3)
        expect(h.writes).toEqual([expected[1]])
      })

      test.each(['list', 'reopened editor'])('a blocked tap in the %s reports a new accessible error', async (place) => {
        const { first, session } = await saveBeforeLock('GAME_STARTING')
        const error = '[role="status"][aria-live="polite"]:not([data-closed])'
        const editor = place === 'reopened editor'

        expect(document.querySelector(error)?.textContent ?? '').toContain('Something went wrong.')
        await click('Close')
        await settle(400)

        if (editor) {
          await click('Edit Page 2')
          await click('Perk 101', `${SHEET} button`)
        }

        expect(document.querySelector(error)).toBeNull()
        await click('Confirm', editor ? `${SHEET} button` : undefined)
        expect(h.reads.get(path)).toBe(first + 1)
        expect(h.writes).toEqual(saved)

        const notice = document.querySelector(error)

        expect(notice?.textContent ?? '').toContain('Something went wrong.')
        expect(notice?.closest('[aria-hidden="true"], [hidden], [inert]')).toBeNull()
        await h.say(path, session)
        expect(h.writes).toEqual(saved)

        if (editor) {
          await click('Back', `${SHEET} button`)
          await settle(400)
        }

        await click('Confirm')
        expect(h.writes).toEqual(activated)
      })
    })
  })
})
