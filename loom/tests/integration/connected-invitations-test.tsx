import { flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths, type LcuResult } from '@shoma/protocol-contract'
import { onlineManager } from '@tanstack/solid-query'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { gameflowPhaseDescriptor } from '@/core/lcu/queries'
import { i18n } from '@/i18n'

import {
  connectedHarness,
  emit,
  installConnectedLayoutHooks,
  loseConnection,
  openAt,
  readScreen,
  reconnect,
  SESSION,
  settle,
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

describe('received lobby invitations', () => {
  const path = LcuPaths.lobby.receivedInvitations
  const invite = { fromSummonerName: 'Pilot', gameConfig: { gameMode: 'Swiftplay' }, invitationId: 'first' }
  const next = { ...invite, fromSummonerName: 'Scout', invitationId: 'second' }
  const answers = 'button[aria-label="Accept"], button[aria-label="Decline"]'

  beforeEach(() => {
    const request = connectedHarness.transport.request.bind(connectedHarness.transport)

    connectedHarness.transport.setState(path, [invite])

    connectedHarness.transport.request = (url, method, body) => {
      if (url.startsWith(`${path}/`) && method === LcuHttpMethod.POST) {
        connectedHarness.writes.push(`${method} ${url}`)
        connectedHarness.transport.setState(path, [])

        return Promise.resolve({ content: null, status: 204 })
      }

      return request(url, method, body)
    }
  })

  function expectHidden() {
    expect(document.body.textContent).not.toContain('invited you to')
    expect(document.querySelectorAll(answers)).toHaveLength(0)
    expect(connectedHarness.writes).toEqual([])
  }

  test('localizes missing invitation details when switching language with a toast open', async () => {
    connectedHarness.transport.setState(path, [{ gameConfig: { mapId: 11 }, invitationId: 'first' }])
    await openAt('/connected/lobby', { phase: 'Lobby' })
    expect(document.body.textContent).toContain('Unknown player invited you to Map 11')

    await i18n.changeLanguage('es')
    await settle(260)
    expect(document.body.textContent).toContain('Un jugador desconocido te invitó a Mapa 11')
    expect(document.querySelector('button[aria-label="Aceptar"]')).not.toBeNull()
  })

  test('a failed answer shows an error, then restores the invite for a retry', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })

    const request = connectedHarness.transport.request.bind(connectedHarness.transport)

    connectedHarness.transport.request = (url, method, body) => {
      if (url.startsWith(`${path}/`) && method === LcuHttpMethod.POST) {
        connectedHarness.transport.request = request

        return Promise.resolve({ content: null, status: 500 })
      }

      return request(url, method, body)
    }

    document.querySelector<HTMLButtonElement>(answers)?.click()
    await settle(260)
    expect(document.body.textContent).toContain(i18n.t('errors.generic'))
    expect(document.querySelectorAll(answers)).toHaveLength(0)

    document.querySelector<HTMLButtonElement>('[role="status"] button[aria-label="Close"]')?.click()
    await settle(260)
    expect(document.body.textContent).not.toContain(i18n.t('errors.generic'))
    expect(document.body.textContent).toContain('Pilot invited you to Swiftplay')
    expect(document.querySelectorAll(answers)).toHaveLength(2)

    document.querySelector<HTMLButtonElement>(answers)?.click()
    await settle(260)
    expect(connectedHarness.writes).toEqual([`POST ${path}/first/accept`])
    expect(document.querySelectorAll(answers)).toHaveLength(0)
  })

  test('a cache read of champ select invalidates the tap even if ReadyCheck returns before dispatch', async () => {
    await openAt('/connected/lobby', { phase: 'ReadyCheck' })

    const pending = Promise.withResolvers<LcuResult>()
    const request = connectedHarness.transport.request.bind(connectedHarness.transport)
    const { queryKey } = gameflowPhaseDescriptor
    let held = false

    connectedHarness.transport.request = (url, method, body) => {
      if (url === path) {
        held = true
        connectedHarness.transport.request = request

        return pending.promise
      }

      return request(url, method, body)
    }

    document.querySelector<HTMLButtonElement>(answers)?.click()
    flush()

    await settle()
    expect(held).toBe(true)
    connectedHarness.transport.mockGameflowPhase('ChampSelect')

    const champSelectRead = connectedHarness.queryClient.invalidateQueries({ exact: true, queryKey })

    await settle(0)
    await champSelectRead
    flush()

    expect(connectedHarness.queryClient.getQueryData(queryKey)).toBe('ChampSelect')
    connectedHarness.transport.mockGameflowPhase('ReadyCheck')

    const readyCheckRead = connectedHarness.queryClient.invalidateQueries({ exact: true, queryKey })

    await settle(0)
    await readyCheckRead
    flush()

    expect(connectedHarness.queryClient.getQueryData(queryKey)).toBe('ReadyCheck')
    pending.resolve({ content: [invite], status: 200 })
    await settle(100)
    expect(connectedHarness.writes).toEqual([])
    expect(document.querySelectorAll(answers)).toHaveLength(2)
  })

  test.each([true, false])('private phase still closes the invite, list GET fails first: %s', async (first) => {
    await openAt('/connected/lobby', { phase: 'Lobby' })

    const phase = Promise.withResolvers<LcuResult>()
    const list = Promise.withResolvers<LcuResult>()
    const request = connectedHarness.transport.request.bind(connectedHarness.transport)
    const { queryKey } = gameflowPhaseDescriptor
    const held = new Map<string, Promise<LcuResult>>([
      [LcuPaths.gameflow.phase, phase.promise],
      [path, list.promise],
    ])

    connectedHarness.transport.request = (url, method, body) => {
      const answer = held.get(url)

      held.delete(url)

      return answer ?? request(url, method, body)
    }

    document.querySelector<HTMLButtonElement>(answers)?.click()
    flush()

    expect(held.size).toBe(0)
    connectedHarness.transport.mockGameflowPhase('ChampSelect')

    const block = () => {
      phase.resolve({ content: 'ChampSelect', status: 200 })
    }
    const fail = () => {
      list.reject(new Error('invitation read failed'))
    }

    if (first) {
      fail()
      await settle()
      block()
    } else {
      block()
      await settle()
      fail()
    }

    await settle(260)
    expect(connectedHarness.queryClient.getQueryData(queryKey)).toBe('ChampSelect')
    expectHidden()
    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await settle()
    expect(document.querySelectorAll(answers)).toHaveLength(2)
  })

  test('champ select removes the focused invitation before its exit animation finishes', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })

    const buttons = [...document.querySelectorAll<HTMLButtonElement>(answers)]
    const [button] = buttons

    expect(buttons).toHaveLength(2)
    button?.focus()
    expect(document.activeElement).toBe(button)

    const exit = Promise.withResolvers<void>()
    const toast = button?.closest('[role="status"]')

    expect(toast?.textContent).toContain('Pilot invited')

    if (!toast) {
      throw new Error('Missing toast element')
    }

    // Keep the 200ms CSS exit pending in jsdom.
    Object.defineProperty(toast, 'getAnimations', {
      value: () => {
        return [{ finished: exit.promise, playState: 'running' }]
      },
    })

    try {
      connectedHarness.transport.emitUpdate(LcuPaths.gameflow.phase, 'ChampSelect')
      flush()

      await settle(0)
      expect(connectedHarness.queryClient.getQueryData(gameflowPhaseDescriptor.queryKey)).toBe('ChampSelect')

      for (const element of buttons) {
        expect(element.isConnected).toBe(false)
      }

      button?.focus()
      button?.click()
      expect(document.activeElement).not.toBe(button)
      expectHidden()
    } finally {
      exit.resolve()
    }

    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await settle()
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    expect(document.body.textContent).toContain('Pilot invited you to Swiftplay')
    expect(connectedHarness.writes).toEqual([])
  })

  test('no invitation or answers when opening directly in champ select', async () => {
    connectedHarness.transport.mockChampSelectSession({ ...SESSION, gameMode: 'CHERRY' })
    await openAt('/connected/champ-select', { phase: 'ChampSelect' })

    expect(readScreen()).toBe('champ-select')
    expectHidden()
  })

  test.each(['GameStart', 'InProgress', 'Reconnect'])('ignores late invitations on the lobby screen in %s', async (phase) => {
    await openAt('/connected/lobby', { phase })
    await emit(path, [next])
    expect(readScreen()).toBe('lobby')
    expectHidden()
  })

  test('the phase must be known, and an old lobby read cannot undo champ select', async () => {
    connectedHarness.delays.set(LcuPaths.gameflow.phase, 200)
    await openAt('/connected/lobby', { phase: 'Lobby' })
    expectHidden()
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await settle(250)
    expectHidden()
  })

  test('withdraws both buttons before navigation and only restores current invitations once', async () => {
    connectedHarness.delays.set(LcuPaths.champSelect.session, 800)
    await openAt('/connected/lobby', { phase: 'Lobby' })
    expect(document.body.textContent).toContain('Pilot invited you to Swiftplay')
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await settle(260)
    expect(readScreen()).toBe('lobby')
    expectHidden()
    await emit(path, [invite, next])
    await emit(LcuPaths.gameflow.phase, 'GameStart')
    await emit(LcuPaths.gameflow.phase, 'InProgress')
    await emit(LcuPaths.gameflow.phase, 'Reconnect')
    expectHidden()

    connectedHarness.transport.setState(path, [
      { ...invite, state: 'Expired' },
      { ...invite, canAcceptInvitation: false },
      next,
    ])

    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await settle(80)
    expect(document.body.textContent).not.toContain('Pilot invited')
    expect(document.body.textContent).toContain('Scout invited you to Swiftplay')
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    await emit(path, [next, next])
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    expect(connectedHarness.writes).toEqual([])
  })

  test('an expired invitation stays gone when a delayed read arrives', async () => {
    connectedHarness.delays.set(path, 200)
    await openAt('/connected/lobby', { phase: 'Lobby' })
    await emit(path, [])
    await settle(250)
    expectHidden()
  })

  test.each(['None', 'Matchmaking', 'ReadyCheck', 'WaitingForStats', 'PreEndOfGame', 'EndOfGame'])(
    'keeps invitations outside the match in %s',
    async (phase) => {
      await openAt('/connected/lobby', { phase })
      expect(document.body.textContent).toContain('Pilot invited you to Swiftplay')
      expect(document.querySelectorAll(answers)).toHaveLength(2)
    },
  )

  test('does not replay an offline click when back in the lobby', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })

    const button = document.querySelector<HTMLButtonElement>(answers)

    expect(button).not.toBeNull()

    try {
      onlineManager.setOnline(false)
      button?.click()
      flush()

      await settle()
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')
      await emit(LcuPaths.gameflow.phase, 'Lobby')
    } finally {
      onlineManager.setOnline(true)
      flush()
    }

    await settle(100)
    expect(connectedHarness.writes).toEqual([])
  })

  test('waits for the phase again after losing the relay in a lobby', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })
    expect(document.querySelectorAll(answers)).toHaveLength(2)
    loseConnection()
    await settle(260)
    expectHidden()
    connectedHarness.transport.mockGameflowPhase('InProgress')
    connectedHarness.delays.set(LcuPaths.gameflow.phase, 200)
    await reconnect()
    expectHidden()
    await settle(250)
    expectHidden()
  })

  describe.each(['Accept', 'Decline'])('%s', (answer) => {
    async function openInvite() {
      await openAt('/connected/lobby', { phase: 'Lobby' })

      const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${answer}"]`)

      if (!button) {
        throw new Error(`Missing ${answer}`)
      }

      return button
    }

    test('sends exactly one answer in a lobby', async () => {
      const button = await openInvite()

      button.click()
      button.click()
      flush()

      await settle(100)
      expect(connectedHarness.writes).toEqual([`POST ${path}/first/${answer.toLowerCase()}`])
    })

    test('a click after the event but before Solid renders does nothing', async () => {
      const button = await openInvite()

      connectedHarness.transport.emitUpdate(LcuPaths.gameflow.phase, 'ChampSelect')
      button.click()
      flush()

      await settle(100)
      expect(connectedHarness.writes).toEqual([])
    })

    test('a pending answer cannot outlive a trip through champ select', async () => {
      const button = await openInvite()

      connectedHarness.delays.set(LcuPaths.gameflow.phase, 200)

      button.click()
      flush()

      await settle()
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')
      await emit(LcuPaths.gameflow.phase, 'Lobby')
      await settle(500)
      expect(connectedHarness.writes).toEqual([])
      expect(document.querySelectorAll(answers)).toHaveLength(2)
    })
  })
})
