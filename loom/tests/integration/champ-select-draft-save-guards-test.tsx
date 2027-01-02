import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test } from 'vitest'

import { companionInventoryDescriptor, gameflowSessionDescriptor } from '@/core/lcu/queries'

import {
  ARAM,
  ARENA,
  click,
  find,
  isDisabled,
  pickEmote,
  RADIO,
  readText,
  settle,
  setupChampSelectCosmeticsHarness,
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

  const places = [
    ['another account', { gameId: 777, owner: OTHER }],
    ['another account in the same game', { owner: OTHER }],
    ['another game', { gameId: 777 }],
  ] as const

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
