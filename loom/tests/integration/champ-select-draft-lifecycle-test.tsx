import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test } from 'vitest'

import { companionInventoryDescriptor, emoteCatalogDescriptor, gameflowSessionDescriptor } from '@/core/lcu/queries'
import { withSimCompanion } from '@/sim/sim-cosmetics'

import {
  ARAM,
  ARENA,
  captures,
  click,
  find,
  isDisabled,
  loseConnection,
  pickEmote,
  RADIO,
  readTabs,
  readText,
  settle,
  setupChampSelectCosmeticsHarness,
  SHEET,
  SPELLS,
  TAKE,
} from '../helpers/champ-select-cosmetics-harness'

const h = setupChampSelectCosmeticsHarness()

describe('a draft', () => {
  const OTHER = { gameName: 'Other', puuid: 'sim-other', summonerId: 43 }
  const dialogButton = '[role="alertdialog"] button'

  // The client goes on from here with whatever is set, and tells of it
  async function become(changes: { gameId?: number; owner?: typeof OTHER }): Promise<void> {
    const session = h.readSession()
    const team = Array.isArray(session.myTeam) ? session.myTeam : []
    const content = {
      ...session,
      ...(changes.gameId === undefined ? {} : { gameId: changes.gameId }),
      myTeam: team.map((member) => {
        return member.cellId === session.localPlayerCellId ? { ...member, ...changes.owner } : member
      }),
    }

    h.replies.set(LcuPaths.champSelect.session, { content, status: 200 })

    if (changes.gameId !== undefined) {
      const flow = Object(h.world.request('GET', gameflowSessionDescriptor.path).content)

      h.replies.set(gameflowSessionDescriptor.path, {
        content: { ...flow, gameData: { ...flow.gameData, gameId: changes.gameId } },
        status: 200,
      })
    }

    if (changes.owner) {
      h.replies.set(LcuPaths.summoner.currentSummoner, { content: changes.owner, status: 200 })
    }
  }

  const lcuPrefix = 'lcu'

  // As useLcuCacheClear asks for everything again
  async function comeBack(): Promise<void> {
    await h.notifyReconnect()
    await h.queryClient.invalidateQueries({ queryKey: [lcuPrefix] })
    flush()
    await settle(100)
  }

  async function reconnectAsOther(): Promise<void> {
    await loseConnection()
    await become({ owner: OTHER })
    await h.reconnect()
  }

  test.each([
    ['inventory', companionInventoryDescriptor.path, 'Tacticians'],
    ['identity', LcuPaths.summoner.currentSummoner, 'Tacticians'],
    ['catalog', emoteCatalogDescriptor.path, 'Emotes'],
    ['loadout', LcuPaths.loadouts.account, 'Emotes'],
  ])('shows none of the last account while the next %s waits', async (_name, path, tab) => {
    const { promise, resolve } = Promise.withResolvers<void>()

    await h.open('finalization', ARAM)
    await click(tab, '[role="tab"]')

    await (tab === 'Emotes' ? pickEmote('Left', 'Sim Emote 05') : click('Sim Wolf'))

    h.replies.set(companionInventoryDescriptor.path, { content: withSimCompanion(111), status: 200 })

    const loadout = structuredClone(h.world.request('GET', LcuPaths.loadouts.account))

    if (Array.isArray(loadout.content)) {
      loadout.content[0].loadout.EMOTES_WHEEL_CENTER.itemId = 9006
    }

    h.replies.set(LcuPaths.loadouts.account, loadout)

    const { content } = h.world.request('GET', emoteCatalogDescriptor.path)
    const catalog = Array.isArray(content) ? content : []

    h.replies.set(emoteCatalogDescriptor.path, {
      content: catalog.map((emote) => {
        const owned = emote.itemId !== 9005

        return { ...emote, name: `Other ${emote.itemId}`, owned, ownershipType: owned ? 'OWNED' : undefined }
      }),
      status: 200,
    })

    h.holds.set(`GET ${path}`, promise)
    await reconnectAsOther()
    expect(isDisabled('Confirm')).toBe(true)

    if (tab === 'Emotes') {
      expect(document.querySelector('button[aria-label*="Sim Emote"]')).toBeNull()

      if (path === emoteCatalogDescriptor.path) {
        await click('Left: None')
        expect(find('Sim Emote 05', `${SHEET} button`)).toBeUndefined()
        await click('Back', `${SHEET} button`)
        await settle(400)
      } else {
        expect(document.querySelector('button[aria-label^="Center: "]')).toBeNull()
      }
    } else {
      expect(find('Sim Dragon')).toBeUndefined()
      await click('Picks', '[role="tab"]')
      expect(find('Tactician: Sim Dragon')).toBeUndefined()
    }

    h.holds.clear()
    resolve()
    await settle(150)
    await click(tab, '[role="tab"]')
    expect(isDisabled('Confirm')).toBe(true)

    if (tab === 'Emotes') {
      expect(find('Center: Other 9006')).toBeDefined()
      await click('Left: None')
      expect(find('Other 9005', `${SHEET} button`)).toBeUndefined()
      expect(find('Other 9006', `${SHEET} button`)).toBeDefined()
    } else {
      expect(find('Sim Turtle')?.getAttribute('aria-pressed')).toBe('true')
      expect(find('Sim Wolf')?.getAttribute('aria-pressed')).toBe('false')
      await click('Picks', '[role="tab"]')
      expect(find('Tactician: Sim Turtle')).toBeDefined()
    }

    expect(h.writes).toEqual([])
  })

  test.each(['lost', 'refused'])('the next account having the same tactician cannot confirm a write: %s', async (answer) => {
    const { promise, reject } = Promise.withResolvers<void>()

    await h.open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    await click('Sim Wolf')
    await click('Confirm')

    if (answer === 'lost') {
      h.holds.set(TAKE, promise)
    }

    h.replies.set(TAKE, { content: null, status: 409 })

    const before = h.reads.get(companionInventoryDescriptor.path) ?? 0

    await click('Save', '[role="alertdialog"] button')
    expect(h.writes).toEqual([{ body: 121, path: TAKE }])

    if (answer === 'refused') {
      // The first check still sees A, unchanged. The next one would see B.
      expect(h.reads.get(companionInventoryDescriptor.path)).toBeGreaterThanOrEqual(before + 2)
    }

    h.replies.set(companionInventoryDescriptor.path, { content: withSimCompanion(121), status: 200 })
    await reconnectAsOther()

    if (answer === 'lost') {
      // The request has already left. Only the answer is lost.
      reject(new Error('timeout'))
    }

    await settle(500)

    expect(find('Sim Wolf')?.getAttribute('aria-pressed')).toBe('true')
    expect(readText()).not.toContain('Tactician saved')
    expect(h.writes).toHaveLength(1)
  })

  const failedReads = ['identity', 'inventory', 'loadout', 'catalog'] as const

  test.each(failedReads)('does not reuse an account after a failed %s', async (failed) => {
    const paths = {
      catalog: emoteCatalogDescriptor.path,
      identity: LcuPaths.summoner.currentSummoner,
      inventory: companionInventoryDescriptor.path,
      loadout: LcuPaths.loadouts.account,
    }
    const tab = failed === 'catalog' || failed === 'loadout' ? 'Emotes' : 'Tacticians'

    await h.open('finalization', ARAM)
    await click(tab, '[role="tab"]')
    await click(tab === 'Emotes' ? 'Left: None' : 'About Sim Dragon')
    expect(document.querySelector(SHEET)).not.toBeNull()
    await loseConnection()
    await become({ owner: OTHER })
    h.replies.set(paths[failed], { content: null, status: 500 })
    await h.reconnect()
    await settle(400)
    expect(document.querySelector(SHEET)).toBeNull()
    expect(document.querySelector('button[aria-label*="Sim Emote"]')).toBeNull()
    expect(find('Sim Dragon')).toBeUndefined()
    expect(isDisabled('Confirm')).toBe(true)

    if (failed === 'catalog') {
      await click('Left: None')
      expect(find('Sim Emote 05', `${SHEET} button`)).toBeUndefined()
      await click('Back', `${SHEET} button`)
      await settle(400)
    }

    await click('Picks', '[role="tab"]')

    if (tab === 'Tacticians') {
      expect(find('Tactician: Sim Dragon')).toBeUndefined()
    }

    expect(h.writes).toEqual([])

    await become({ owner: OTHER })
    h.replies.set(companionInventoryDescriptor.path, { content: withSimCompanion(111), status: 200 })
    h.replies.delete(emoteCatalogDescriptor.path)
    h.replies.delete(LcuPaths.loadouts.account)
    await comeBack()
    await click(tab, '[role="tab"]')
    expect(isDisabled('Confirm')).toBe(true)

    if (tab === 'Tacticians') {
      expect(find('Sim Turtle')?.getAttribute('aria-pressed')).toBe('true')
    } else {
      expect(find('Center: Sim Emote 03')).toBeDefined()
    }
  })

  test('a verification from the old account cannot overwrite the new inventory or announce success', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const ack = Promise.withResolvers<void>()
    const { path, queryKey } = companionInventoryDescriptor

    await h.open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    await click('Sim Wolf')
    await click('Confirm')
    h.holds.set(TAKE, ack.promise)
    await click('Save', '[role="alertdialog"] button')
    h.holds.set(`GET ${path}`, promise)

    const before = h.reads.get(path) ?? 0

    ack.reject(new Error('timeout'))
    await settle()
    expect(h.reads.get(path)).toBeGreaterThan(before)
    h.holds.clear()
    h.replies.set(path, { content: withSimCompanion(111), status: 200 })
    await reconnectAsOther()
    expect(find('Sim Turtle')?.getAttribute('aria-pressed')).toBe('true')
    resolve()
    await settle(500)
    expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ selectedLoadoutItem: { itemId: 111 } })
    expect(readText()).not.toContain('Tactician saved')
    expect(h.writes).toHaveLength(1)
  })

  test('the same account can confirm a lost answer without another write', async () => {
    const { promise, reject } = Promise.withResolvers<void>()

    await h.open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    await click('Sim Wolf')
    await click('Confirm')
    h.holds.set(TAKE, promise)
    await click('Save', '[role="alertdialog"] button')
    reject(new Error('timeout'))
    await settle(500)
    expect(readText()).toContain('Tactician saved')
    expect(h.writes).toHaveLength(1)
  })

  test('a real loss and return of the same account keeps both the draft and the last PC update', async () => {
    const path = LcuPaths.loadouts.account

    await h.open('finalization', ARAM)
    await become({ gameId: 555 })
    await comeBack()
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    h.freeze(path)
    h.world.request('PATCH', LcuPaths.loadouts.loadout('sim-loadout'), { loadout: { EMOTES_ACE: { itemId: 9010 } } })
    flush()

    await loseConnection()
    await h.reconnect()
    expect(find('Left: Sim Emote 05')).toBeDefined()
    await save()
    expect(h.writes).toEqual([])
    expect(readText()).toContain('This was changed on your PC.')
    h.replies.delete(path)
    await save()
    expect(h.writes).toHaveLength(1)
    expect(h.readSlot('EMOTES_ACE')).toBe(9010)
  })

  test('an Info opener in a new account cannot receive focus from the last one', async () => {
    h.replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
    await h.open('finalization', ARAM)
    await click('Spell', '[role="tab"]')
    await click('About Heal')
    expect(document.querySelector(SHEET)).not.toBeNull()
    await reconnectAsOther()
    await settle(400)
    expect(document.querySelector(SHEET)).toBeNull()
    expect(document.activeElement).not.toBe(find('About Heal'))
    expect(h.writes).toEqual([])
  })

  test('a late inventory read from before the account update never populates the new picker', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const { path, queryKey } = companionInventoryDescriptor

    await h.open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    h.holds.set(`GET ${path}`, promise)
    void h.queryClient.invalidateQueries({ queryKey })
    flush()

    h.holds.clear()
    h.replies.set(path, { content: withSimCompanion(111), status: 200 })
    await become({ owner: OTHER })
    await h.say(LcuPaths.summoner.currentSummoner, OTHER)
    await h.say(LcuPaths.champSelect.session, h.replies.get(LcuPaths.champSelect.session)?.content)
    resolve()
    await settle(200)
    expect(find('Sim Turtle')?.getAttribute('aria-pressed')).toBe('true')
    expect(find('Sim Dragon')?.getAttribute('aria-pressed')).toBe('false')
    expect(h.queryClient.getQueryData(queryKey)).toMatchObject({ selectedLoadoutItem: { itemId: 111 } })
  })

  test.each(['account', 'level', 'mode', 'allowed'])('rechecks a pair of spells after a change of %s', async (change) => {
    h.replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
    await h.open('finalization', ARAM)
    await click('Spell', '[role="tab"]')

    for (const spell of SPELLS) {
      if (find(spell.name)?.getAttribute('aria-pressed') !== 'true') {
        await click(spell.name)
      }
    }

    expect(isDisabled('Confirm')).toBe(false)

    if (change === 'account') {
      await reconnectAsOther()
    } else if (change === 'level') {
      const path = LcuPaths.summoner.currentSummoner

      h.replies.set(path, { content: { ...captures[path].content, summonerLevel: 2 }, status: 200 })
      await comeBack()
    } else if (change === 'mode') {
      await h.say(gameflowSessionDescriptor.path, { gameData: { queue: { gameMode: 'CHERRY', id: ARAM } } })
    }

    find('Confirm')?.click()
    flush()

    expect(h.writes).toHaveLength(change === 'allowed' ? 1 : 0)
  })

  const places = [
    ['another account', { gameId: 777, owner: OTHER }],
    ['another account in the same game', { owner: OTHER }],
    ['another game', { gameId: 777 }],
  ] as const

  // Arena's champ select turned into another one, as after a lost connection
  async function becomeAram(): Promise<() => Promise<void>> {
    const paths = [LcuPaths.champSelect.session, gameflowSessionDescriptor.path]

    h.world.jumpToChampSelect('finalization', ARAM)

    const aram = paths.map((path) => {
      return structuredClone(h.world.request('GET', path))
    })

    return async () => {
      for (const [index, path] of paths.entries()) {
        const { content, status } = aram[index] ?? { content: null, status: 404 }

        h.replies.set(path, { content, status })
      }

      await comeBack()
    }
  }

  describe('in what is open', () => {
    const openSheetSelector = '[role="dialog"]:not([data-closed])'

    function readOpen() {
      return document.querySelector(openSheetSelector)
    }

    test("Arena's reactions are the wheel in ARAM, which has no tabs to go back", async () => {
      const turn = await becomeAram()

      await h.open('pick', ARENA)
      await click('Emotes', '[role="tab"]')
      await click('Reactions', '[role="tab"]')
      await click('Ace: None')
      expect(readOpen()).not.toBeNull()

      await turn()
      await settle(400)
      expect(readTabs()).toContain('Tacticians')
      expect(readOpen()).toBeNull()
      expect(find('Reactions', '[role="tab"]')).toBeUndefined()
      expect(find('Ace: None')).toBeUndefined()
      expect(document.querySelector('button[aria-label^="Center: "]')).not.toBeNull()

      // And Arena starts by its wheel
      h.replies.clear()
      await comeBack()
      expect(find('Ace: None')).toBeUndefined()
      expect(find('Reactions', '[role="tab"]')).toBeDefined()
      expect(h.writes).toEqual([])
    })

    const sheets = [
      [
        "an emote's",
        'Emotes',
        async () => {
          await click(document.querySelector('button[aria-label^="Left: "]')?.getAttribute('aria-label') ?? '')
          await click('Sim Emote 05', `${SHEET} button`)
        },
      ],
      [
        "a tactician's info",
        'Tacticians',
        async () => {
          await click('About Sim Dragon')
        },
      ],
      [
        'the abilities',
        'Picks',
        async () => {
          await click('Abilities')
        },
      ],
    ] as const

    describe.each(sheets)('%s', (_name, tab, openSheet) => {
      test.each(places)('closes in %s, and picks nothing there', async (_place, changes) => {
        await h.open('finalization', ARAM)
        await click(tab, '[role="tab"]')
        await openSheet()

        const late = readOpen()?.querySelector<HTMLElement>(
          tab === 'Emotes' ? 'button:not([aria-label]):not([aria-pressed])' : RADIO,
        )

        await become(changes)
        await comeBack()

        // A tap on the sheet as it goes
        late?.click()
        flush()

        await settle(400)
        expect(readOpen()).toBeNull()

        if (tab !== 'Picks') {
          expect(isDisabled('Confirm')).toBe(true)
          expect(isDisabled('Cancel')).toBe(true)
        }

        expect(h.writes).toEqual([])
      })

      test('stays through a lost connection in the same game', async () => {
        await h.open('finalization', ARAM)
        await click(tab, '[role="tab"]')
        await become({ gameId: 555 })
        await comeBack()
        await openSheet()
        await comeBack()
        expect(readOpen()).not.toBeNull()

        if (tab === 'Emotes') {
          await click('Confirm', `${SHEET} button`)
          await settle(400)
          expect(find('Left: Sim Emote 05')).toBeDefined()
        }
      })
    })

    test("a champion's abilities in the ban close in another game", async () => {
      await h.open('ban', ARENA)
      await click('Abilities of Champ 7')
      expect(readOpen()).not.toBeNull()

      await become({ gameId: 777 })
      await comeBack()
      await settle(400)
      expect(readOpen()).toBeNull()
      expect(h.writes).toEqual([])
    })
  })

  const kinds = [
    [
      'of emotes',
      'Emotes',
      async () => {
        await pickEmote('Left', 'Sim Emote 05')
      },
    ],
    [
      'of a tactician',
      'Tacticians',
      async () => {
        await click('Sim Wolf')
      },
    ],
    [
      'of no tactician',
      'Tacticians',
      async () => {
        await click('None', RADIO)
      },
    ],
  ] as const

  async function save(): Promise<void> {
    await click('Confirm')
    await click('Save', dialogButton)
    await settle(500)
  }

  describe.each(kinds)('%s', (_kind, tab, pick) => {
    test.each(['before render', 'spectating', 'transient', 'champion'])(
      'rechecks the permission after Confirm: %s',
      async (change) => {
        await h.open('finalization', ARAM)
        await click(tab, '[role="tab"]')
        await pick()
        await click('Confirm')

        const path = LcuPaths.champSelect.session
        const session = h.readSession()
        const team = Array.isArray(session.myTeam) ? session.myTeam : []
        const button = find('Save', '[role="alertdialog"] button')

        expect(button).toBeDefined()

        const changed =
          change === 'champion'
            ? {
                ...session,
                myTeam: team.map((member) => {
                  return { ...member, championId: 10 }
                }),
              }
            : { ...session, isSpectating: true }

        for (const content of change === 'transient' ? [changed, session] : [changed]) {
          h.emitTransportUpdate?.(path, content, 200)
        }

        if (change === 'before render') {
          expect(button?.isConnected).toBe(true)
          expect(button?.matches(':disabled')).toBe(false)
          button?.click()
        }

        flush()
        await settle()

        if (change !== 'before render') {
          button?.click()
          flush()
        }

        await settle(300)
        expect(h.writes).toHaveLength(change === 'champion' ? 1 : 0)

        if (change === 'transient') {
          await save()
          expect(h.writes).toHaveLength(1)
        }
      },
    )

    test.each(places)('is gone in %s, where a new one is saved', async (_place, changes) => {
      await h.open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      expect(isDisabled('Confirm')).toBe(false)

      await become(changes)
      await comeBack()
      expect(isDisabled('Confirm')).toBe(true)
      expect(isDisabled('Cancel')).toBe(true)
      expect(h.writes).toEqual([])

      await pick()
      await save()
      expect(h.writes).toHaveLength(1)
    })

    test('stays through a lost connection in the same game, and goes out only when confirmed', async () => {
      await h.open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      await become({ gameId: 555 })
      await comeBack()
      await pick()
      await comeBack()
      expect(isDisabled('Confirm')).toBe(false)
      expect(h.writes).toEqual([])

      await save()
      expect(h.writes).toHaveLength(1)
    })

    test('waits while the account is not the one in the game', { timeout: 15_000 }, async () => {
      h.replies.set(LcuPaths.summoner.currentSummoner, { content: OTHER, status: 200 })
      await h.open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      expect(isDisabled('Confirm')).toBe(true)
      expect(readText()).toContain('Checking whose account this is...')

      h.replies.clear()
      await settle(3300)
      await pick()
      await save()
      expect(h.writes).toHaveLength(1)
    })

    test('waits for an account that comes with an error', async () => {
      h.replies.set(LcuPaths.summoner.currentSummoner, {
        content: h.world.request('GET', LcuPaths.summoner.currentSummoner).content,
        status: 500,
      })

      await h.open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      expect(isDisabled('Confirm')).toBe(true)
    })

    test.each([
      ['before SAVE', false],
      ['while it is being read', true],
    ])('is not sent once the game says it is in progress, %s', async (_when, isLate) => {
      const { promise, resolve } = Promise.withResolvers<void>()
      const { path } = gameflowSessionDescriptor

      await h.open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      h.freeze(path)

      const inProgress = { ...Object(h.world.request('GET', path).content), phase: 'InProgress' }

      if (!isLate) {
        await h.say(path, inProgress)
      }

      await click('Confirm')
      h.holds.set(`GET ${path}`, promise)
      await click('Save', '[role="alertdialog"] button')

      if (isLate) {
        await h.say(path, inProgress)
      }

      h.holds.clear()
      resolve()
      await settle(500)
      expect(h.writes).toEqual([])
      expect(readText()).toContain('It can no longer be changed in this game')
    })

    test('confirmed is not sent once the game says it is another, whatever an old answer says', async () => {
      const { path } = gameflowSessionDescriptor

      await h.open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      await click('Confirm')
      h.freeze(path)

      const { gameData } = Object(h.world.request('GET', path).content)

      await h.say(path, {
        gameData: { ...gameData, gameId: 7002, queue: { gameMode: 'CHERRY', id: ARENA } },
        phase: 'ChampSelect',
      })

      // An old answer takes the screen back
      await h.queryClient.invalidateQueries({ queryKey: ['lcu'] })
      flush()

      await settle(100)

      if (find('Save', '[role="alertdialog"] button') === undefined) {
        await click('Confirm')
      }

      await click('Save', '[role="alertdialog"] button')
      await settle(500)
      expect(h.writes).toEqual([])
      expect(readText()).toContain('It can no longer be changed in this game')
    })

    test.each(['Lobby', 'InProgress', 'left'])('being saved is not sent once out of champ select: %s', async (phase) => {
      const { promise, resolve } = Promise.withResolvers<void>()
      const path = tab === 'Emotes' ? LcuPaths.loadouts.account : companionInventoryDescriptor.path

      await h.open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      await click('Confirm')
      h.holds.set(`GET ${path}`, promise)
      await click('Save', '[role="alertdialog"] button')

      if (phase === 'left') {
        h.disposeScreen()
      } else {
        await h.say(LcuPaths.gameflow.phase, phase)
        // Back before the answer comes
        await h.say(LcuPaths.gameflow.phase, 'ChampSelect')
      }

      h.holds.clear()
      resolve()
      await settle(500)
      expect(h.writes).toEqual([])
    })
  })
})
