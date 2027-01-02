import { flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useNavigationStore } from '@/core/navigation'
import { useRelayStore } from '@/core/state/relay-store'
import { useUiStore } from '@/core/state/ui-store'
import { i18n } from '@/i18n'

import {
  AHRI,
  closeLostModal,
  connectedHarness,
  createTurn,
  emit,
  enterChampSelect,
  findAnswer,
  goBack,
  goForward,
  installConnectedLayoutHooks,
  loseConnection,
  openAt,
  openChat,
  openConfirm,
  press,
  readCurrentPath,
  readField,
  readHistorySocialLevel,
  readScreen,
  reconnect,
  SESSION,
  settle,
  write,
} from '../helpers/connected-layout-harness'

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return () => {
        return connectedHarness.transport
      }
    },
  }
})

installConnectedLayoutHooks()

describe('the match starts', () => {
  test.each(['/connected/select-position?slot=first', '/connected/create-lobby', '/connected/quick-play', '/connected/lobby'])(
    'opens champ select from %s',
    async (url) => {
      await openAt(url)
      await emit(LcuPaths.champSelect.session, SESSION)
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')

      expect(readScreen()).toBe('champ-select')
      expect(readCurrentPath()).toBe('/connected/champ-select')
      expect(globalThis.location.pathname).toBe('/')
    },
  )

  test('stays where it is when the client skips champ select', async () => {
    await openAt('/connected/quick-play')
    await emit(LcuPaths.champSelect.session, { ...SESSION, skipChampionSelect: true })
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('quick-play')
  })

  test('stays where it is when it loads into a game that skips champ select', async () => {
    connectedHarness.transport.mockChampSelectSession({ ...SESSION, skipChampionSelect: true })
    await openAt('/connected/quick-play', { phase: 'ChampSelect' })

    expect(readScreen()).toBe('quick-play')
  })

  test('opens a custom game, which has neither search nor ready check', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
  })

  test.each([
    [true, 'quick-play'],
    [false, 'champ-select'],
  ])('back from a lost connection, waits for a session slower than the phase (skips: %s)', async (skips, screen) => {
    await openAt('/connected/quick-play')
    useRelayStore.getState().lose('pc')
    flush()
    connectedHarness.transport.mockGameflowPhase('ChampSelect')
    connectedHarness.transport.mockChampSelectSession({ ...SESSION, skipChampionSelect: skips })
    connectedHarness.delays.set(LcuPaths.champSelect.session, 60)
    useRelayStore.getState().setConnected()
    flush()
    await settle(30)
    expect(readScreen()).toBe('quick-play')
    await settle(100)
    expect(readScreen()).toBe(screen)
  })

  test('live, opens at once though the session is loading', async () => {
    await openAt('/connected/lobby')
    connectedHarness.delays.set(LcuPaths.champSelect.session, 10_000)
    useRelayStore.getState().lose('pc')
    flush()
    useRelayStore.getState().setConnected()
    flush()
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
  })

  test('going back does not reopen it, and the next match still does', async () => {
    await openAt('/connected/select-position?slot=first')
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    globalThis.history.back()
    await settle(400)
    await emit(LcuPaths.champSelect.session, { ...SESSION, gameMode: 'CLASSIC' })

    expect(readScreen()).toBe('lobby')

    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
  })

  describe('and the connection drops', () => {
    beforeEach(async () => {
      await openAt('/connected/select-position?slot=first')
      await emit(LcuPaths.champSelect.session, { ...SESSION, gameId: 1 })
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')
      expect(readScreen()).toBe('champ-select')
    })

    test('another game that started meanwhile opens, though the last one was left', async () => {
      await goBack()
      expect(readScreen()).toBe('lobby')
      loseConnection()
      connectedHarness.transport.mockChampSelectSession({ ...SESSION, gameId: 2 })
      await reconnect()

      expect(readScreen()).toBe('champ-select')
    })

    test('the same game, left before, stays left', async () => {
      await goBack()
      loseConnection()
      await reconnect()
      expect(readScreen()).toBe('lobby')

      loseConnection()
      await closeLostModal()
      await reconnect()
      expect(readScreen()).toBe('lobby')
    })

    test('the same game opens again when only closing the notice left it', async () => {
      loseConnection()
      await closeLostModal()
      expect(readScreen()).toBe('lobby')
      await reconnect()

      expect(readScreen()).toBe('champ-select')
    })
  })

  test("opens it in a background tab, whose timers don't run in time", async () => {
    await openAt('/connected/lobby')

    const now = vi.spyOn(Date, 'now')

    // The clock jumps a second between the change and the next tick
    now.mockReturnValueOnce(Date.now()).mockReturnValue(Date.now() + 1000)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    now.mockRestore()

    expect(readScreen()).toBe('champ-select')
  })

  test('closes Social and its chat over the screens, keeps the draft, and lets them open again', async () => {
    await openAt('/connected/select-position?slot=first')
    await openChat(AHRI.id)
    await write('one sec')
    useUiStore.getState().setLobbyInviteOverlayOpen(true)
    flush()
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(useUiStore.getState()).toMatchObject({
      isLobbyInviteOverlayOpen: false,
      isSocialOpen: false,
      openChat: { id: AHRI.id, open: false },
    })

    await openChat(AHRI.id)
    expect(readField().value).toBe('one sec')
    await emit(LcuPaths.champSelect.session, { ...SESSION, gameMode: 'CLASSIC' })
    expect(useUiStore.getState().openChat.open).toBe(true)
  })

  test('keeps the chat open beside the screens in a wide window', async () => {
    await openAt('/connected/create-lobby', { wide: true })
    await openChat(AHRI.id)
    await write('one sec')
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')

    expect(readScreen()).toBe('champ-select')
    expect(readField().value).toBe('one sec')
  })
})

describe('the screen a lobby was created from, left behind champ select', () => {
  const CREATE = `POST ${LcuPaths.lobby.lobby}`
  const LAYOUTS: [string, boolean, number][] = [
    ['over the screens', false, 1],
    ['beside the screens', true, 2],
  ]
  // Transitions between screens cut short by another one, which the browser reports as an AbortError
  let aborted = 0

  beforeEach(() => {
    let current: object | null = null

    aborted = 0

    vi.stubGlobal('CSS', {
      supports: () => {
        return true
      },
    })

    Reflect.set(document, 'startViewTransition', (callback: (() => Promise<void> | void) | { update: () => Promise<void> }) => {
      const transition = {}
      const update = typeof callback === 'function' ? callback : callback.update

      aborted += current === null ? 0 : 1
      current = transition

      const updateCallbackDone = new Promise((resolve) => {
        setTimeout(resolve, 0)
      }).then(() => {
        return update()
      })

      setTimeout(() => {
        current = current === transition ? null : current
      }, 200)

      return { updateCallbackDone }
    })

    connectedHarness.transport.setState(LcuPaths.gameQueues.queues, [
      {
        category: 'PvP',
        description: 'Draft',
        gameMode: 'CLASSIC',
        id: 400,
        mapId: 11,
        queueAvailability: 'Available',
        type: 'NORMAL',
      },
    ])
  })

  afterEach(() => {
    Reflect.deleteProperty(document, 'startViewTransition')
  })

  test('a pending create cannot replace a reopened draft', async () => {
    const request = connectedHarness.transport.request.bind(connectedHarness.transport)
    const pending = Promise.withResolvers<void>()

    connectedHarness.transport.request = async (path, method, body) => {
      const result = await request(path, method, body)

      if (path === LcuPaths.lobby.lobby && method === LcuHttpMethod.POST) {
        await pending.promise
      }

      return result
    }

    await openConfirm()
    await press('Confirm')
    expect(connectedHarness.writes).toEqual([CREATE])
    await goBack()
    expect(readScreen()).toBe('lobby')
    useNavigationStore.getState().pushScreen({ screen: 'create-lobby' })
    await settle(60)
    await press('Next')

    const draft = findAnswer('createLobby.next')

    expect(draft).toBeDefined()
    pending.resolve()
    await settle(60)
    expect(readCurrentPath()).toBe('/connected/create-lobby')
    expect(findAnswer('createLobby.next')).toBe(draft)
  })

  // As the player gets there: creates the lobby, opens Social and a chat, and the match starts
  async function playFromCreate(wide: boolean): Promise<void> {
    await openConfirm(wide)
    await press('Confirm')
    await settle(300)
    expect(connectedHarness.writes).toEqual([CREATE])
    expect(readScreen()).toBe('lobby')
    await openChat(AHRI.id)
    await enterChampSelect()
    expect(readScreen()).toBe('champ-select')
    connectedHarness.clearWrites()
    aborted = 0
  }

  describe.each(LAYOUTS)('with Social %s', (_layout, wide, backs) => {
    test.each(['one at a time', 'at once'])('Back gets to champ select again, not to it (%s)', async (pace) => {
      await playFromCreate(wide)

      for (let back = 0; back < backs; back += 1) {
        globalThis.history.back()
        await settle(pace === 'at once' ? 0 : 400)
      }

      await settle(400)
      expect(readScreen()).toBe('champ-select')
      expect(readCurrentPath()).toBe('/connected/champ-select')
      expect(useUiStore.getState().openChat.open).toBe(false)
      expect(aborted).toBe(0)
      expect(connectedHarness.writes).toEqual([])

      // Nor is the player kept there
      await goBack()
      expect(readScreen()).toBe('lobby')
      await settle(400)
      expect(readScreen()).toBe('lobby')
    })

    test('once champ select is over, a lobby can be created again', async () => {
      await playFromCreate(wide)

      for (let back = 0; back < backs; back += 1) {
        await goBack()
      }

      await emit(LcuPaths.champSelect.session, null)
      await emit(LcuPaths.gameflow.phase, 'Lobby')
      await settle(400)
      expect(readScreen()).toBe('lobby')

      useNavigationStore.getState().pushScreen({ screen: 'create-lobby' })
      flush()
      await settle(400)
      await press('Next')
      await press('Next')
      await press('Confirm')
      expect(connectedHarness.writes).toEqual([CREATE])
    })
  })

  // As on an iPad: the lobby's entry with the chat is gone over to the one under it, the same screen again
  test.each([
    ['one at a time', 400],
    ['at once', 0],
  ])('two Backs over a chat closed since, and Forward, cut no transition short (%s)', async (_pace, gap) => {
    await openAt('/connected/lobby', { phase: 'Lobby', wide: true })
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
    await settle(100)
    useNavigationStore.getState().pushScreen({ screen: 'create-lobby' })
    flush()
    await settle(300)
    await enterChampSelect()
    expect(readScreen()).toBe('champ-select')
    aborted = 0

    for (let back = 0; back < 2; back += 1) {
      globalThis.history.back()
      await settle(gap)
    }

    await settle(300)
    expect(readScreen()).toBe('lobby')
    expect(readHistorySocialLevel()).toBe(0)
    await goForward()
    expect(readScreen()).toBe('champ-select')
    expect(useUiStore.getState().openChat.open).toBe(false)
    expect(aborted).toBe(0)
  })

  test('a chat opened over it leaves it no way back either', async () => {
    await openConfirm(true)
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
    await settle()
    await press('Confirm')
    await settle(300)
    expect(readScreen()).toBe('lobby')
    await enterChampSelect()

    await goBack()
    expect(readScreen()).toBe('champ-select')
    await goBack()
    expect(readScreen()).toBe('champ-select')
    await settle(400)
    expect(readHistorySocialLevel()).toBe(0)
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test.each<[string, string[], string[]]>([
    ['nothing changes', [], [CREATE]],
    ['a search starts', ['Matchmaking'], [CREATE]],
    ['champ select starts', ['ChampSelect'], []],
    ['champ select starts and is over', ['ChampSelect', 'Lobby'], []],
  ])('a Confirm held by the client while %s', async (_change, phases, sent) => {
    await openConfirm()
    connectedHarness.delays.set(LcuPaths.gameflow.phase, 200)
    await press('Confirm')
    expect(connectedHarness.writes).toEqual([])

    for (const phase of phases) {
      await emit(LcuPaths.gameflow.phase, phase)
    }

    await settle(300)
    expect(connectedHarness.writes).toEqual(sent)
  })

  // Nobody says whether the answer or the event is the newer one
  test.each<{ answer: unknown; event: string | null; label: string; sent: string[] }>([
    { answer: 'ChampSelect', event: 'ReadyCheck', label: 'champ select, and an event of the check before it', sent: [] },
    { answer: {}, event: null, label: 'no phase', sent: [] },
    { answer: 'Lobby', event: 'Matchmaking', label: 'the lobby, and an event of the search', sent: [CREATE] },
  ])('a Confirm answered with $label', async ({ answer, event, sent }) => {
    await openConfirm()
    connectedHarness.transport.setState(LcuPaths.gameflow.phase, answer)
    connectedHarness.delays.set(LcuPaths.gameflow.phase, 200)
    await press('Confirm')

    if (event !== null) {
      await emit(LcuPaths.gameflow.phase, event)
    }

    await settle(300)
    expect(connectedHarness.writes).toEqual(sent)
  })

  test('a Confirm in a champ select not heard of yet creates nothing, and goes there', async () => {
    await openConfirm()
    connectedHarness.transport.setState(LcuPaths.champSelect.session, SESSION)
    connectedHarness.transport.mockGameflowPhase('ChampSelect')
    await press('Confirm')
    await settle(400)
    expect(connectedHarness.writes).toEqual([])
    expect(readScreen()).toBe('champ-select')
  })

  test('nor does one while the client skips champ select, which says so', async () => {
    await openConfirm()
    await enterChampSelect({ ...SESSION, skipChampionSelect: true })
    await press('Confirm')
    await press('Confirm')
    expect(connectedHarness.writes).toEqual([])
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(i18n.t('createLobby.createError'))
  })
})

describe('turn notifications', () => {
  const shown: string[] = []

  beforeEach(async () => {
    shown.length = 0

    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted'

        constructor(_title: string, { tag = '' }: NotificationOptions = {}) {
          shown.push(tag.split(':')[0] ?? '')
        }

        close() {}
      },
    )

    await openAt('/connected/lobby')
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
  })

  test('come once per action, also away from champ select and back', async () => {
    await emit(LcuPaths.champSelect.session, createTurn('ban', 25))
    expect(shown).toEqual(['your-turn-ban'])

    useNavigationStore.getState().pushScreen({ screen: 'lobby' })
    flush()
    await settle(60)
    await emit(LcuPaths.champSelect.session, createTurn('pick', 25, { id: 2 }))
    expect(readScreen()).toBe('lobby')
    expect(shown).toEqual(['your-turn-ban', 'your-turn-pick'])

    useNavigationStore.getState().pushScreen({ screen: 'champ-select' })
    flush()
    await settle(60)
    expect(readScreen()).toBe('champ-select')
    expect(shown).toEqual(['your-turn-ban', 'your-turn-pick'])
  })

  test('the low timer comes once, though the clock wavers around ten', async () => {
    for (const seconds of [9, 10, 9, 10, 8]) {
      await emit(LcuPaths.champSelect.session, createTurn('pick', seconds))
    }

    expect(shown).toEqual(['your-turn-pick', 'low-timer'])
  })

  test("the first pick's waits for the reveal of the bans to end", async () => {
    await emit(LcuPaths.champSelect.session, createTurn('pick', 31, { isInProgress: false }))
    expect(shown).toEqual([])

    await emit(LcuPaths.champSelect.session, createTurn('pick', 31))
    expect(shown).toEqual(['your-turn-pick'])
  })

  test('the next champ select tells its turns again', async () => {
    await emit(LcuPaths.champSelect.session, createTurn('pick', 25))
    await emit(LcuPaths.champSelect.session, null)
    await emit(LcuPaths.champSelect.session, createTurn('pick', 25))

    expect(shown).toEqual(['your-turn-pick', 'your-turn-pick'])
  })

  test('another game tells its turns again, though the ids repeat and its start was missed', async () => {
    await emit(LcuPaths.champSelect.session, { ...createTurn('ban', 25), gameId: 1 })
    loseConnection()
    connectedHarness.transport.mockChampSelectSession({ ...createTurn('ban', 25), gameId: 2 })
    await reconnect()

    expect(shown).toEqual(['your-turn-ban', 'your-turn-ban'])
  })

  test('the same turn is not told again after closing the notice of the lost connection', async () => {
    await emit(LcuPaths.champSelect.session, { ...createTurn('ban', 9), gameId: 1 })
    expect(shown).toEqual(['your-turn-ban', 'low-timer'])
    loseConnection()
    await closeLostModal()
    await reconnect()

    expect(shown).toEqual(['your-turn-ban', 'low-timer'])
  })

  test('nothing is told from what the client said before the connection dropped', async () => {
    await emit(LcuPaths.champSelect.session, { ...createTurn('pick', 10), gameId: 1 })
    loseConnection()
    await settle(1500)
    expect(shown).toEqual(['your-turn-pick'])

    connectedHarness.delays.set(LcuPaths.champSelect.session, 80)
    connectedHarness.transport.mockChampSelectSession({ ...createTurn('pick', 8), gameId: 1 })
    useRelayStore.getState().setConnected()
    flush()
    await settle(40)
    expect(shown).toEqual(['your-turn-pick'])
    await settle(100)
    expect(shown).toEqual(['your-turn-pick', 'low-timer'])
  })
})
