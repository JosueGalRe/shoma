import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test, vi } from 'vitest'

import { champSelectSessionDescriptor, gameflowSessionDescriptor } from '@/core/lcu/queries'

import {
  ARAM,
  beforeRender,
  click,
  find,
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

describe('rune suppression and write guards', () => {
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

  test.each([true, false])('Mayhem closes an open sheet and invalidates its tap before render (editor: %s)', async (editor) => {
    const session = await openPage(editor)
    const confirm = find('Confirm', `${SHEET} button`)

    expect(confirm).toBeDefined()
    deliverSession({ ...session, gameMode: 'KIWI' })
    confirm?.click()
    flush()

    await settle()
    expect(h.writes).toEqual([])
    expect(readTabs()).not.toContain('Rune')
    expect(find('Picks', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
    expect(readText()).not.toContain('Select runes')
    await h.say(champSelect.session, session)
    expect(readTabs()).toContain('Rune')
    expect(find('Picks', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    expect(h.writes).toEqual([])
  })

  test('Mayhem from gameflow counts only for this game, even before the map arrives', async () => {
    const session = await openPage(true)
    const queue = { gameMode: 'KIWI', id: ARAM }
    const { path } = gameflowSessionDescriptor

    await h.say(path, { gameData: { gameId: 99, queue } })
    expect(find('Confirm', `${SHEET} button`)).toBeDefined()
    await h.say(path, { gameData: { gameId: session.gameId, queue } })
    expect(readTabs()).not.toContain('Rune')
    expect(find('Edit Page 2')).toBeUndefined()
    expect(h.writes).toEqual([])
  })

  test.each([true, false])('a temporary rune suppression stops pending actions (editor: %s)', async (editor) => {
    const session = await openPage(editor)
    const pages = Promise.withResolvers<void>()
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const sent = editor ? expected.slice(0, 1) : []

    h.holds.set(`GET ${perks.pages}`, pages.promise)
    await click('Confirm', `${SHEET} button`)
    expect(h.writes).toEqual(sent)
    deliverSession({ gameData, map }, gameflowSessionDescriptor.path)
    deliverSession({ gameData, map: { id: 12 } }, gameflowSessionDescriptor.path)
    h.holds.clear()
    pages.resolve()
    flush()

    await settle()
    expect(h.writes).toEqual(sent)
    expect(readTabs()).toContain('Rune')
  })

  test.each([0, 1, 2])('Mayhem cancels the pending send after %s recommendation writes', async (sent) => {
    const session = await openPage(false)
    const pending = Promise.withResolvers<void>()
    const key = `SEND ${expected[sent]?.path}`
    const held = vi.spyOn(h.holds, 'get')

    h.holds.set(key, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(held).toHaveBeenCalledWith(key)
    expect(h.writes).toEqual(expected.slice(0, sent))
    await h.say(champSelect.session, { ...session, queueId: 2400 })
    await h.say(champSelect.session, session)
    h.holds.delete(key)
    pending.resolve()
    await settle()
    expect(h.writes).toEqual(expected.slice(0, sent))
    expect(readTabs()).toContain('Rune')
  })

  test('a late map read cannot restore the editor after rune suppression', async () => {
    const session = await openPage(true)
    const { path, queryKey: gameflowKey } = gameflowSessionDescriptor
    const stale = Promise.withResolvers<void>()
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }

    h.holds.set(`GET ${path}`, stale.promise)

    const pending = h.queryClient.invalidateQueries({ exact: true, queryKey: gameflowKey })

    await h.say(path, { gameData, map })
    h.holds.clear()
    stale.resolve()
    await pending
    await settle()
    expect(readTabs()).not.toContain('Rune')
    expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
    await h.say(path, { gameData, map: { id: 12 } })
    await click('Rune', '[role="tab"]')
    await click('Page 2')
    expect(find('Edit Page 2')).toBeDefined()
    expect(find('Recommender')).toBeDefined()
    expect(h.writes).toEqual([])
  })

  test.each([
    ['cards', { allowSubsetChampionPicks: true, timer: { phase: 'BAN_PICK' } }, false],
    ['ordinary picks', { allowSubsetChampionPicks: false, timer: { phase: 'BAN_PICK' } }, true],
    ['unknown phase', { timer: {} }, true],
    ['another game', { gameId: 99 }, false],
  ] as const)('recommendation read with %s', async (_name, fields, allowed) => {
    const session = await openPage(false)

    h.replies.set(champSelect.session, { content: { ...session, ...fields }, status: 200 })
    await click('Confirm', `${SHEET} button`)
    expect(h.writes).toEqual(allowed ? expected : [])
  })

  test.each([false, true])('a late session read cannot undo the cards update (editor: %s)', async (editor) => {
    const session = await openPage(editor)
    const pages = Promise.withResolvers<void>()
    const stale = Promise.withResolvers<void>()
    const key = `GET ${perks.pages}`
    const before = h.reads.get(perks.pages) ?? 0

    h.holds.set(key, pages.promise)
    await click('Confirm', `${SHEET} button`)
    expect(h.reads.get(perks.pages)).toBe(before + 1)
    expect(h.writes).toEqual(editor ? expected.slice(0, 1) : [])
    h.holds.set(`GET ${champSelect.session}`, stale.promise)

    const pending = h.queryClient.invalidateQueries({ exact: true, queryKey })

    await beforeRender(async () => {
      deliverSession({ ...session, allowSubsetChampionPicks: true, timer: { phase: 'BAN_PICK' } })

      expect(h.queryClient.getQueryData(queryKey)).toMatchObject({
        allowSubsetChampionPicks: true,
        timer: { phase: 'BAN_PICK' },
      })

      h.holds.clear()
      stale.resolve()
      await pending
      expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
      expect(find('Confirm', `${SHEET} button`)?.isConnected).toBe(true)
      pages.resolve()
    })

    await settle()
    expect(h.writes).toEqual(editor ? expected.slice(0, 1) : [])
  })

  async function expectRunesUnavailable() {
    expect(h.writes).toEqual([])

    if (find('Back', `${SHEET} button`)) {
      await click('Back', `${SHEET} button`)
      await settle(400)
    }

    if (find(page.name, RADIO) && !isDisabled('Confirm')) {
      await click('Confirm')
    }

    expect(h.writes).toEqual([])
    expect(readTabs()).not.toContain('Rune')
    expect(find('Edit Page 2')).toBeUndefined()
    expect(find('Recommender')).toBeUndefined()
    expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
    expect(readTabs()).toContain('Spell')
  }

  test.each([{ queueId: 2400 }, { gameMode: 'KIWI' }])('private Mayhem session blocks the list: %o', async (mode) => {
    const session = await openPage(false)
    const count = h.reads.get(champSelect.session) ?? 0

    h.replies.set(champSelect.session, { content: { ...session, ...mode }, status: 200 })
    await click('Confirm', `${SHEET} button`)
    expect(h.reads.get(champSelect.session)).toBeGreaterThan(count)
    await expectRunesUnavailable()
    await h.say(gameflowSessionDescriptor.path, { gameData: { gameId: 99, queue: { id: ARAM } }, map: { id: 12 } })
    expect(readTabs()).not.toContain('Rune')
    await h.say(champSelect.session, session)
    await click('Rune', '[role="tab"]')
    await click('Page 2')
    expect(find('Edit Page 2')).toBeDefined()
    await click('Confirm')
    expect(h.writes).toEqual([expected[1]])
  })

  test('private map suppression survives an unrelated gameflow during the read', async () => {
    const session = await openPage(false)
    const { path } = gameflowSessionDescriptor
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const pending = Promise.withResolvers<void>()
    const count = h.reads.get(path) ?? 0

    h.replies.set(path, { content: { gameData, map }, status: 200 })
    h.holds.set(`GET ${path}`, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(h.reads.get(path)).toBeGreaterThan(count)
    await h.say(path, { gameData: { ...gameData, gameId: 99 }, map: { id: 12 } })
    pending.resolve()
    await settle()
    await expectRunesUnavailable()
    await h.say(champSelect.session, session)
    expect(readTabs()).not.toContain('Rune')
    await h.say(path, { gameData, map: { id: 12 } })
    expect(readTabs()).toContain('Rune')
  })

  test.each(['map', 'session'])('a late private %s cannot disable runes in another selection', async (source) => {
    const session = await openPage(false)
    const path = source === 'map' ? gameflowSessionDescriptor.path : champSelect.session
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const content = source === 'map' ? { gameData, map } : { ...session, queueId: 2400 }
    const pending = Promise.withResolvers<void>()
    const count = h.reads.get(path) ?? 0

    h.replies.set(path, { content, status: 200 })
    h.holds.set(`GET ${path}`, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(h.reads.get(path)).toBeGreaterThan(count)
    await h.say(champSelect.session, { ...session, gameId: 99 })
    pending.resolve()
    await settle()
    expect(h.writes).toEqual([])
    expect(readTabs()).toContain('Rune')
    expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ gameId: 99, queueId: ARAM })
  })

  test('a newer session allows another tap after a stale private Mayhem reply', async () => {
    const session = await openPage(false)
    const pending = Promise.withResolvers<void>()
    const count = h.reads.get(champSelect.session) ?? 0

    h.replies.set(champSelect.session, { content: { ...session, queueId: 2400 }, status: 200 })
    h.holds.set(`GET ${champSelect.session}`, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(h.reads.get(champSelect.session)).toBeGreaterThan(count)
    await h.say(champSelect.session, session)
    pending.resolve()
    await settle()
    expect(h.writes).toEqual([])
    expect(readTabs()).toContain('Rune')
    await click('Back', `${SHEET} button`)
    await settle(400)
    await click('Confirm')
    expect(h.writes).toEqual([expected[1]])
  })

  test('private map suppression also rules out manual activation from the list', async () => {
    const session = await openPage(false)
    const { path } = gameflowSessionDescriptor
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const count = h.reads.get(path) ?? 0

    h.replies.set(path, { content: { gameData, map }, status: 200 })
    await click('Confirm', `${SHEET} button`)
    expect(h.reads.get(path)).toBeGreaterThan(count)
    await expectRunesUnavailable()
    await h.say(champSelect.session, session)
    expect(readTabs()).not.toContain('Rune')
    await h.say(path, { gameData: { ...gameData, gameId: 99 }, map: { id: 12 } })
    expect(readTabs()).not.toContain('Rune')
    await h.say(path, { gameData, map: { id: 12 } })
    await click('Rune', '[role="tab"]')
    await click('Page 2')
    await click('Confirm')
    expect(h.writes).toEqual([expected[1]])
  })

  test('an older private map cannot undo a newer update allowing runes', async () => {
    const session = await openPage(false)
    const { path } = gameflowSessionDescriptor
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const pending = Promise.withResolvers<void>()
    const count = h.reads.get(path) ?? 0

    h.replies.set(path, { content: { gameData, map }, status: 200 })
    h.holds.set(`GET ${path}`, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(h.reads.get(path)).toBeGreaterThan(count)
    await h.say(path, { gameData, map: { id: 12 } })
    pending.resolve()
    await settle()
    expect(h.writes).toEqual([])
    expect(readTabs()).toContain('Rune')
    await click('Back', `${SHEET} button`)
    await settle(400)
    await click('Confirm')
    expect(h.writes).toEqual([expected[1]])
  })

  test.each([true, false])('a held page PUT belongs to the screen, leaving for lobby: %s', async (leave) => {
    const session = await openPage(true)
    const pending = Promise.withResolvers<void>()
    const key = `SEND PUT ${perks.page(2)}`
    const held = vi.spyOn(h.holds, 'get')

    h.holds.set(key, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(held).toHaveBeenCalledWith(key)
    expect(h.writes).toEqual([])

    if (leave) {
      h.leaveSelection()
      await settle()
      expect(readText()).toContain('Lobby')
      expect(readTabs()).toEqual([])

      const next = { ...session, gameId: 99, queueId: 2400, timer: { phase: 'FINALIZATION' } }

      await h.say(champSelect.session, next)
      h.queryClient.setQueryData(queryKey, champSelectSessionDescriptor.parse(next))
    } else {
      await click('Picks', '[role="tab"]')
    }

    pending.resolve()
    await settle()
    expect(h.writes).toEqual(leave ? [] : expected.slice(0, 1))
  })

  test('another game in queue 450 cannot lift current map suppression', async () => {
    const session = await openPage(true)
    const { path } = gameflowSessionDescriptor
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }

    await h.say(path, { gameData, map })
    expect(readTabs()).not.toContain('Rune')
    await h.say(path, { gameData: { ...gameData, gameId: 99 }, map: { id: 12 } })
    expect(readTabs()).not.toContain('Rune')
    await h.say(champSelect.session, session)
    expect(readTabs()).not.toContain('Rune')
    await h.say(path, { gameData, map: { id: 12 } })
    await click('Rune', '[role="tab"]')
    await click('Page 2')
    expect(find('Edit Page 2')).toBeDefined()
    expect(find('Recommender')).toBeDefined()
    await h.say(path, { gameData, map })
    expect(readTabs()).not.toContain('Rune')
    await h.say(champSelect.session, { ...session, gameId: 100 })
    expect(readTabs()).toContain('Rune')
    expect(h.writes).toEqual([])
  })

  test('the map can still suppress a recommendation during finalization', async () => {
    const session = await openPage(false)

    h.replies.set(gameflowSessionDescriptor.path, {
      content: {
        gameData: { gameId: session.gameId, queue: { id: ARAM } },
        map: { id: 12, properties: { suppressRunesMasteriesPerks: true } },
      },
      status: 200,
    })

    await click('Confirm', `${SHEET} button`)
    expect(h.writes).toEqual([])
    expect(readText()).toContain('Something went wrong.')
  })

  test('a queued page write still checks the phase at dispatch', async () => {
    const session = await openPage(false)
    let atDispatch: unknown
    const stop = h.queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'pending') {
        stop()
        deliverSession({ ...session, timer: { phase: 'GAME_STARTING' } })
        atDispatch = { sent: h.writes.length, session: h.queryClient.getQueryData(queryKey) }
      }
    })

    await click('Confirm', `${SHEET} button`)
    expect(atDispatch).toMatchObject({ sent: 0, session: { timer: { phase: 'GAME_STARTING' } } })
    expect(h.writes).toEqual([])
  })

  test('a failed activation reports the partial save without sending spells or retrying', async () => {
    await openPage(false)
    h.replies.set(`PUT ${perks.currentPage}`, { content: null, status: 500 })
    await click('Confirm', `${SHEET} button`)
    expect(h.writes).toEqual(expected.slice(0, 2))
    expect(readText()).toContain('Something went wrong.')
  })
})
