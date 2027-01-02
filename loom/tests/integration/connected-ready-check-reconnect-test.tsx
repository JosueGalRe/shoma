import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { onlineManager } from '@tanstack/solid-query'
import { describe, expect, test, vi } from 'vitest'

import { readyCheckDescriptor } from '@/core/lcu/queries'
import { useUiStore } from '@/core/state/ui-store'
import { i18n } from '@/i18n'

import {
  AHRI,
  choose,
  closeLostModal,
  connectedHarness,
  createReadyCheck,
  emit,
  findAnswer,
  findDialog,
  findSearch,
  findSocialButton,
  flushMicrotasks,
  installConnectedLayoutHooks,
  isReady,
  loseConnection,
  openAt,
  openChat,
  pressEnter,
  readField,
  readHidden,
  readRing,
  reconnect,
  rejectDisconnectedRequest,
  resize,
  settle,
} from '../helpers/connected-layout-harness'
import { ACCEPT, DECLINE, installInertFocusGuard, openMatch } from '../helpers/connected-layout-ready-check'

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

describe('a match found', () => {
  installInertFocusGuard()

  describe.each([
    ['as the app opens', false],
    ['after a drop', true],
  ])('read %s', (_when, drops) => {
    test.each<[string, number, [string, string]]>([
      ['before an event', 100, ACCEPT],
      ['before an event', 100, DECLINE],
      ['after a newer event', 900, ACCEPT],
      ['after a newer event', 900, DECLINE],
    ])('%s (%i ms), keeps the button chosen and answers once: %s', async (_order, delay, [key, path]) => {
      if (drops) {
        await openMatch({ key, open: 'nothing', wide: false })
        loseConnection()
        await settle(100)
        connectedHarness.delays.set(LcuPaths.matchmaking.readyCheck, delay)
        await reconnect()
        await settle(200)
      } else {
        connectedHarness.transport.mockReadyCheck(createReadyCheck(3))
        connectedHarness.delays.set(LcuPaths.matchmaking.readyCheck, delay)
        await openAt('/connected/lobby')
        await settle(200)
      }

      // The read already took 3
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(5.1))
      await settle(200)

      const answer = findAnswer(key)

      answer?.focus()
      flush()
      await settle(700)
      expect(connectedHarness.queryClient.getQueryData(readyCheckDescriptor.queryKey)).toMatchObject({ timer: 5.1 })
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(5.9))
      expect(findAnswer(key)).toBe(answer)
      expect(document.activeElement).toBe(answer)

      const sent = vi.spyOn(connectedHarness.transport, 'request').mockClear()

      answer?.click()
      await flushMicrotasks()

      // Without reading it first
      expect(
        sent.mock.calls.find(([to]) => {
          return to.startsWith(LcuPaths.matchmaking.readyCheck)
        }),
      ).toEqual([path, 'POST', undefined])

      await settle(100)

      expect(
        sent.mock.calls.filter(([, method]) => {
          return method === 'POST'
        }),
      ).toHaveLength(1)
    })
  })

  test.each([ACCEPT, DECLINE])('turned without a drop, the phone keeps the button chosen: %s', async (key, path) => {
    const { readPosts } = await openMatch({ key, open: 'Social', wide: false })
    const answer = findAnswer(key)

    for (const wide of [true, false]) {
      await resize(wide)
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(wide ? 4 : 5))
      expect(document.activeElement).toBe(answer)
    }

    await pressEnter()
    expect(readPosts()).toEqual([path])
  })

  test('answered with the phone offline, it is not sent once it is back', async () => {
    const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })

    onlineManager.setOnline(false)
    flush()
    connectedHarness.transport.request = rejectDisconnectedRequest

    await choose(ACCEPT[0])

    const before = vi.fn(rejectDisconnectedRequest)

    connectedHarness.transport.request = before
    onlineManager.setOnline(true)
    flush()
    await settle(200)

    expect(
      before.mock.calls.filter(([, method]) => {
        return method === 'POST'
      }),
    ).toEqual([])

    expect(readPosts()).toEqual([])
  })

  describe('and the connection drops', () => {
    test.each<{ answer: [string, string]; open: string; turns: boolean[]; wide: boolean }>([
      { answer: ACCEPT, open: 'nothing', turns: [], wide: false },
      { answer: ACCEPT, open: 'Social', turns: [], wide: false },
      { answer: DECLINE, open: 'Social', turns: [], wide: true },
      { answer: DECLINE, open: 'Social', turns: [true], wide: false },
      { answer: ACCEPT, open: 'Social', turns: [false], wide: true },
      { answer: DECLINE, open: 'a chat', turns: [], wide: false },
      { answer: ACCEPT, open: 'a chat', turns: [], wide: true },
      { answer: ACCEPT, open: 'a chat', turns: [true, false], wide: false },
      { answer: DECLINE, open: 'a chat', turns: [false], wide: true },
      { answer: ACCEPT, open: "Social's sheet", turns: [], wide: false },
      { answer: DECLINE, open: "Social's sheet", turns: [], wide: true },
      { answer: ACCEPT, open: "Social's sheet", turns: [true], wide: false },
      { answer: DECLINE, open: "Social's sheet", turns: [false], wide: true },
      { answer: DECLINE, open: "the lobby's sheet", turns: [], wide: false },
      { answer: ACCEPT, open: "the lobby's sheet", turns: [], wide: true },
      { answer: ACCEPT, open: "the lobby's sheet", turns: [true], wide: false },
      { answer: DECLINE, open: "the lobby's sheet", turns: [false], wide: true },
    ])(
      'it asks for the answer anew once it is back, over $open (wide: $wide, turns: $turns)',
      async ({ answer: [key, path], open, turns, wide }) => {
        const { readPosts } = await openMatch({ key, open, wide })
        const answer = findAnswer(key)

        loseConnection()
        await settle(400)

        for (const isWideNow of turns) {
          await resize(isWideNow)
        }

        expect(answer?.closest('[inert]')).not.toBeNull()
        await reconnect()
        await settle(400)
        // The match may be another: the keyboard stays in the notice, on neither answer
        expect(document.activeElement).toBe(findDialog())
        expect(readHidden()).toBeNull()
        await pressEnter()
        expect(readPosts()).toEqual([])
        expect(findAnswer(key)).toBe(answer)
        expect(isReady(key)).toBe(true)
        await choose(key)
        expect(readPosts()).toEqual([path])

        // It gives the focus back to what's under it
        await emit(LcuPaths.gameflow.phase, 'Lobby')
        await settle(400)

        if (open !== 'nothing' && !(turns.at(-1) ?? wide)) {
          expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull()
        }

        expect(readHidden()).toBeNull()
        expect(readPosts()).toEqual([path])
      },
    )

    test.each<[string, unknown]>([
      ['is out of time', { playerResponse: 'None', state: 'InProgress', timer: 11 }],
      ['was accepted on the PC', { playerResponse: 'Accepted', state: 'InProgress', timer: 4 }],
      ['is another one', { playerResponse: 'None', state: 'InProgress', timer: 1 }],
    ])('Enter answers nothing once the match %s', async (_name, readyCheck) => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'Social', wide: false })
      const dialog = findDialog()

      loseConnection()
      await settle(400)
      connectedHarness.transport.setState(LcuPaths.matchmaking.readyCheck, readyCheck)
      await reconnect()
      await settle(400)
      expect(findDialog()).toBe(dialog)
      // Nothing behind it either
      expect(document.activeElement?.closest('button')).toBeNull()
      expect(readHidden()).toBeNull()
      await pressEnter()
      expect(readPosts()).toEqual([])
    })

    test('accepted on the PC meanwhile, it can still be declined', async () => {
      const { readPosts } = await openMatch({ key: DECLINE[0], open: 'nothing', wide: false })

      loseConnection()
      connectedHarness.transport.setState(LcuPaths.matchmaking.readyCheck, createReadyCheck(4, { playerResponse: 'Accepted' }))
      await reconnect()
      await settle(400)
      await pressEnter()
      expect(readPosts()).toEqual([])
      await choose(DECLINE[0])
      expect(readPosts()).toEqual([DECLINE[1]])
    })

    test.each<[string, [string, string], 'click' | 'keyboard' | 'space' | 'touch']>([
      ['read', ACCEPT, 'click'],
      ['read', DECLINE, 'keyboard'],
      ['told', ACCEPT, 'keyboard'],
      ['told', DECLINE, 'click'],
      ['read', DECLINE, 'touch'],
      ['told', ACCEPT, 'touch'],
      ['told', DECLINE, 'space'],
    ])('until it is %s again, no answer leaves, then or later: %s, %s', async (how, [key, path], gesture) => {
      const { readPosts } = await openMatch({ key, open: 'nothing', wide: false })
      const answer = findAnswer(key)

      loseConnection()
      await settle(400)
      connectedHarness.delays.set(LcuPaths.matchmaking.readyCheck, how === 'read' ? 600 : 5000)
      // Another match, that a drop hides
      connectedHarness.transport.setState(LcuPaths.matchmaking.readyCheck, createReadyCheck(1))
      await reconnect()
      await settle(200)

      answer?.focus()
      flush()

      if (gesture === 'touch') {
        answer?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
        flush()
      } else if (gesture === 'space') {
        answer?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ' ' }))
        flush()
      } else {
        answer?.click()
        await flushMicrotasks()
      }

      expect(readPosts()).toEqual([])
      expect(findDialog()?.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe('Updating...')
      expect([isReady(ACCEPT[0]), isReady(DECLINE[0])]).toEqual([false, false])
      // Within reach of the keyboard
      expect(answer?.disabled).toBe(false)

      await (how === 'told' ? emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(1)) : settle(500))

      expect(findDialog()?.querySelector('[role="progressbar"]')).toBeNull()
      expect(isReady(key)).toBe(true)
      expect(document.activeElement).toBe(findDialog())

      // Let go now
      if (gesture === 'touch') {
        answer?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
        await flushMicrotasks()
      } else {
        await pressEnter()
      }

      await settle(200)
      expect(readPosts()).toEqual([])

      if (gesture === 'click') {
        answer?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
        answer?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
        await flushMicrotasks()
      } else {
        await choose(key)
      }

      await settle(100)
      expect(readPosts()).toEqual([path])
    })

    test("what says it's updating takes no room, with the mode's icon or while the maps are still being read", async () => {
      const icon = '/lol-game-data/assets/icon.png'

      connectedHarness.transport.setState(LcuPaths.lobby.lobby, { gameConfig: { queueId: 450 }, localMember: {}, members: [] })

      connectedHarness.transport.setState(LcuPaths.gameQueues.queues, [
        { category: 'PvP', description: 'ARAM', gameMode: 'ARAM', id: 450, mapId: 12, queueAvailability: 'Available' },
      ])

      connectedHarness.transport.setState(LcuPaths.maps.maps, [
        { assets: { 'game-select-icon-active': icon }, gameMode: 'ARAM', id: 12 },
      ])

      connectedHarness.delays.set(LcuPaths.maps.maps, 60_000)
      await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })

      for (const hasIcon of [false, true]) {
        const atRest = readRing()

        expect(atRest).toHaveLength(hasIcon ? 2 : 1)
        expect(Boolean(findDialog()?.querySelector('img'))).toBe(hasIcon)
        loseConnection()
        connectedHarness.delays.set(LcuPaths.matchmaking.readyCheck, 5000)
        await reconnect()

        // Beside the text, with nothing else in the ring's column
        const loader = findDialog()?.querySelector('[role="progressbar"]')

        expect(readRing()).toEqual(atRest)
        expect(loader?.parentElement).toBe(atRest[0])

        connectedHarness.delays.set(LcuPaths.maps.maps, 0)
        await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(4))
        expect(findDialog()?.querySelector('[role="progressbar"]')).toBeNull()
        expect(readRing()).toEqual(atRest)

        if (!hasIcon) {
          // The next connection reads them
          loseConnection()
          // As the transport does with what was on its way
          connectedHarness.transport.cancelPending()
          await settle(60)
          await reconnect()
          await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(5))
        }
      }
    })

    test.each<{ answer: [string, string]; closing: string; phaseDelay: number; readDelay: number }>([
      { answer: ACCEPT, closing: 'Enter', phaseDelay: 0, readDelay: 0 },
      { answer: DECLINE, closing: 'a tap', phaseDelay: 0, readDelay: 0 },
      { answer: DECLINE, closing: 'Enter', phaseDelay: 0, readDelay: 1500 },
      { answer: ACCEPT, closing: 'a tap', phaseDelay: 700, readDelay: 0 },
    ])(
      'the notice closed with $closing, the match comes back on neither answer (read in $readDelay ms, its phase in $phaseDelay): $answer',
      async ({ answer: [key, path], closing, phaseDelay, readDelay }) => {
        const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })

        loseConnection()
        await settle(400)

        if (closing === 'Enter') {
          expect(document.activeElement?.textContent).toBe(i18n.t('common.close'))
          await pressEnter()
        } else {
          await closeLostModal()
        }

        // It goes with everything else the client had said
        expect(findDialog()).toBeFalsy()
        connectedHarness.delays.set(LcuPaths.matchmaking.readyCheck, readDelay)
        connectedHarness.delays.set(LcuPaths.gameflow.phase, phaseDelay)
        connectedHarness.transport.setState(LcuPaths.matchmaking.readyCheck, createReadyCheck(1))
        await reconnect()
        await settle(Math.max(readDelay, phaseDelay) + 400)
        expect(findDialog()).toBeTruthy()
        await pressEnter()
        expect(readPosts()).toEqual([])
        expect(document.activeElement).toBe(findDialog())
        await choose(key)
        expect(readPosts()).toEqual([path])
      },
    )

    test('the notice closed and that match gone, or without one, the next opens on Accept', async () => {
      await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })
      loseConnection()
      await settle(400)
      await closeLostModal()
      connectedHarness.transport.mockReadyCheck(null)
      connectedHarness.transport.mockGameflowPhase('Matchmaking')
      await reconnect()
      await settle(400)

      for (const loses of [false, true]) {
        if (loses) {
          await emit(LcuPaths.matchmaking.readyCheck, null, 404)
          await emit(LcuPaths.gameflow.phase, 'Matchmaking')
          await settle(400)
          loseConnection()
          await settle(400)
          await closeLostModal()
          await reconnect()
          await settle(400)
        }

        expect(findDialog()).toBeFalsy()
        await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(1))
        await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
        await settle(400)
        expect(document.activeElement).toBe(findAnswer(ACCEPT[0]))
      }
    })

    test('part of it, or what it was before, confirms nothing', async () => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', wide: false })

      loseConnection()
      // The old connection's last words
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(3))
      connectedHarness.delays.set(LcuPaths.matchmaking.readyCheck, 5000)
      await reconnect()

      for (const readyCheck of [
        { timer: 4 },
        { state: 'InProgress', timer: 4 },
        createReadyCheck(4, { state: 'StrangerNotReady' }),
      ]) {
        await emit(LcuPaths.matchmaking.readyCheck, readyCheck)
        expect(isReady(ACCEPT[0])).toBe(false)
        await choose(ACCEPT[0])
      }

      expect(readPosts()).toEqual([])
      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(5))
      expect(isReady(ACCEPT[0])).toBe(true)

      // Lost again, it's old again
      loseConnection()
      await reconnect()
      await settle(100)
      expect(isReady(ACCEPT[0])).toBe(false)
      await choose(ACCEPT[0])
      expect(readPosts()).toEqual([])
    })

    test('a read that fails waits for the next event, and a match nobody tells of goes away', { timeout: 10_000 }, async () => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', timer: 10, wide: false })
      const baseRequest = connectedHarness.transport.request.bind(connectedHarness.transport)

      connectedHarness.transport.request = (path, method, body) => {
        return path === LcuPaths.matchmaking.readyCheck ? Promise.reject(new Error('timeout')) : baseRequest(path, method, body)
      }

      loseConnection()
      await settle(1200)
      await reconnect()
      await settle(1000)
      expect(findDialog()).not.toBeNull()
      await settle(2500)
      expect(findDialog()).toBeNull()
      expect(document.querySelector('main')?.closest('[inert]')).toBeNull()

      await emit(LcuPaths.matchmaking.readyCheck, createReadyCheck(1))
      await settle(400)
      expect(findDialog()).not.toBeNull()
      await choose(ACCEPT[0])
      expect(readPosts()).toEqual([ACCEPT[1]])
    })

    test('another match at the same second starts its own countdown', async () => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'nothing', timer: 9, wide: false })

      loseConnection()
      await settle(2200)
      expect(findAnswer(ACCEPT[0])?.disabled).toBe(true)
      await reconnect()
      await settle(200)
      expect(isReady(ACCEPT[0])).toBe(true)
      await choose(ACCEPT[0])
      expect(readPosts()).toEqual([ACCEPT[1]])
    })

    test('and time runs out meanwhile, the focus goes to the match, not to its button', async () => {
      const { readPosts } = await openMatch({ key: ACCEPT[0], open: 'Social', timer: 10, wide: false })

      loseConnection()
      await settle(1200)
      expect(findAnswer(ACCEPT[0])?.disabled).toBe(true)
      connectedHarness.transport.setState(LcuPaths.matchmaking.readyCheck, createReadyCheck(11))
      await reconnect()
      await settle(400)
      expect(document.activeElement).toBe(findDialog())
      await pressEnter()
      expect(readPosts()).toEqual([])
    })

    test('and the notice is closed with a chat open, the focus goes to Social', async () => {
      await openAt('/connected/lobby', { party: true, phase: 'Lobby' })
      findSocialButton()?.focus()
      findSocialButton()?.click()
      flush()
      await settle(400)

      const row = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(({ textContent }) => {
        return textContent.includes(AHRI.gameName)
      })

      // With the keyboard
      row?.focus()
      row?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
      row?.click()
      flush()
      await settle(400)
      readField().focus()
      flush()
      loseConnection()
      await settle(400)
      await closeLostModal()
      expect(useUiStore.getState()).toMatchObject({ isSocialOpen: true, openChat: { open: false } })
      expect(findSearch()?.closest('[role="dialog"]')?.contains(document.activeElement)).toBe(true)
      expect(readHidden()).toBeNull()
    })
  })

  test.each([false, true])('is blocked by a lost connection, and back once it is over (wide: %s)', async (wide) => {
    await openAt('/connected/lobby', { phase: 'Matchmaking', wide })
    await openChat(AHRI.id)
    await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await settle(400)

    const dialog = findDialog()

    loseConnection()
    await settle(400)
    await resize(!wide)

    const notice = [...document.querySelectorAll('[role="alertdialog"]')].find((each) => {
      return each !== dialog
    })

    expect(notice?.closest('[inert], [aria-hidden="true"]')).toBeNull()
    expect(notice?.contains(document.activeElement)).toBe(true)
    expect(dialog?.closest('[inert]')).not.toBeNull()

    await reconnect()
    await settle(400)
    expect(findDialog()).toBe(dialog)
    expect(dialog?.closest('[inert], [aria-hidden="true"]')).toBeNull()
    expect(findSearch()?.closest('[inert]')).not.toBeNull()
  })
})
