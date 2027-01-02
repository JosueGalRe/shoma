import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test, vi } from 'vitest'

import { useUiStore } from '@/core/state/ui-store'
import { i18n } from '@/i18n'

import {
  AHRI,
  connectedHarness,
  emit,
  expectSocial,
  findDialog,
  findSearch,
  findSocialButton,
  goBack,
  installConnectedLayoutHooks,
  loseConnection,
  openAt,
  openChat,
  pressEscape,
  readCurrentPath,
  readField,
  readHidden,
  readHistorySocialLevel,
  reconnect,
  resize,
  settle,
  write,
} from '../helpers/connected-layout-harness'
import {
  closeMemberSheet,
  expectOnlyMemberSheet,
  installInertFocusGuard,
  MEMBER,
  openMemberSheet,
} from '../helpers/connected-layout-ready-check'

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

  test.each([
    ['from upright to sideways, with Social docked', false],
    ['from sideways, with Social docked, to upright', true],
  ])('is the same one over everything, told once, as the phone turns %s', async (_name, wide) => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()

    await openAt('/connected/lobby', { phase: 'Matchmaking', wide })
    await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await settle(400)

    const dialog = findDialog()
    const focused = document.activeElement

    expect(dialog?.closest('[data-overlays]')).toBeNull()
    expect(dialog?.contains(focused)).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)

    await resize(!wide)
    expect(findDialog()).toBe(dialog)
    expect(dialog?.closest('[data-overlays], [inert], [aria-hidden="true"]')).toBeNull()
    expect(document.activeElement).toBe(focused)
    expect(play).toHaveBeenCalledTimes(1)

    const answers = [...(dialog?.querySelectorAll('button') ?? [])].filter(({ textContent }) => {
      return textContent === i18n.t('readyCheck.accept') || textContent === i18n.t('readyCheck.decline')
    })

    expect(
      answers.map(({ disabled }) => {
        return disabled
      }),
    ).toEqual([false, false])
  })

  describe.each([
    ['Social', false],
    ['a chat', true],
  ])('with %s open', (_open, hasChat) => {
    test.each<{ key: string; name: string; path: string; wide: boolean }>([
      { key: 'readyCheck.accept', name: 'Accept', path: LcuPaths.matchmaking.readyCheckAccept, wide: false },
      { key: 'readyCheck.decline', name: 'Decline', path: LcuPaths.matchmaking.readyCheckDecline, wide: false },
      { key: 'readyCheck.accept', name: 'Accept, from sideways', path: LcuPaths.matchmaking.readyCheckAccept, wide: true },
      { key: 'readyCheck.decline', name: 'Decline, from sideways', path: LcuPaths.matchmaking.readyCheckDecline, wide: true },
    ])('keeps the focus as the phone turns and back, and then gives it back: $name', async ({ key, path, wide }) => {
      const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()

      play.mockClear()
      await openAt('/connected/lobby', { phase: 'Matchmaking', wide })

      if (hasChat) {
        await openChat(AHRI.id)
        await write('one sec')
      } else {
        useUiStore.getState().setSocialOpen(true)
        flush()
      }

      await settle(400)

      const sent = vi.spyOn(connectedHarness.transport, 'request')

      await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
      await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
      await settle(400)

      const dialog = findDialog()
      const answer = [...(dialog?.querySelectorAll('button') ?? [])].find(({ textContent }) => {
        return textContent === i18n.t(key)
      })

      answer?.focus()
      flush()

      for (const isWideNow of [!wide, wide, !wide, wide]) {
        await resize(isWideNow)
        expect(findDialog()).toBe(dialog)
        expect(answer?.closest('[inert], [aria-hidden="true"]')).toBeNull()
        expect(document.activeElement).toBe(answer)
        // Nothing else takes a tap or the keyboard
        expect(document.querySelector('main')?.closest('[inert]')).not.toBeNull()
        expect(findSearch()?.closest('[inert]')).not.toBeNull()
      }

      expect(play).toHaveBeenCalledTimes(1)
      answer?.click()
      flush()
      await settle()

      expect(
        sent.mock.calls.flatMap(([to, method]) => {
          return method === 'POST' ? [to] : []
        }),
      ).toEqual([path])

      // Declined or not, the client closes it
      await emit(LcuPaths.gameflow.phase, 'Lobby')
      await settle(400)
      expect(findDialog()).toBeNull()
      expect(findSearch()).not.toBeNull()

      if (hasChat) {
        expect(readField().value).toBe('one sec')
        expect(readField().closest('[inert], [aria-hidden="true"]')).toBeNull()
      } else {
        expect(findSearch()?.closest('[inert], [aria-hidden="true"]')).toBeNull()
      }

      if (!wide) {
        // Over the screens, it holds the focus again
        const layer = (hasChat ? readField() : findSearch())?.closest('[role="dialog"]')

        expect(layer?.contains(document.activeElement)).toBe(true)
        expect(document.querySelector('main')?.closest('[aria-hidden="true"]')).not.toBeNull()
        await goBack()
        expect(useUiStore.getState().openChat.open).toBe(false)
        expect(useUiStore.getState().isSocialOpen).toBe(hasChat)
      } else {
        expect(document.querySelector('main')?.closest('[inert], [aria-hidden="true"]')).toBeNull()
      }
    })
  })

  test('closed without turning the phone, gives the focus back to the message being written', async () => {
    await openAt('/connected/lobby', { phase: 'Matchmaking' })
    await openChat(AHRI.id)
    await settle(400)
    readField().focus()
    flush()
    await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await settle(400)
    expect(findDialog()?.contains(document.activeElement)).toBe(true)
    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await settle(400)
    expect(document.activeElement).toBe(readField())
  })

  test('is shown to screen readers over a sheet of Social that opens anew as the phone turns', async () => {
    await openAt('/connected/lobby', { phase: 'Matchmaking' })
    useUiStore.getState().setSocialOpen(true)
    flush()
    await settle(400)
    document.querySelector<HTMLElement>(`button[aria-label="${i18n.t('social.options.title')}"]`)?.click()
    flush()
    await settle(400)
    await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    await settle(400)

    for (const wide of [true, false]) {
      await resize(wide)
      expect(findDialog()?.closest('[inert], [aria-hidden="true"]')).toBeNull()
    }
  })

  describe.each(['match', 'loss'])('a sheet under a %s', (over) => {
    const OPTIONS = 'social.options.title'
    const FRIEND = 'social.addFriend.title'

    async function interrupt(turns: boolean[]): Promise<void> {
      if (over === 'match') {
        await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
        await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
      } else {
        loseConnection()
      }

      await settle(400)

      for (const isWideNow of turns) {
        await resize(isWideNow)
      }

      expect(findDialog()?.contains(document.activeElement)).toBe(true)

      if (over === 'match') {
        const decline = [...(findDialog()?.querySelectorAll('button') ?? [])].find(({ textContent }) => {
          return textContent === i18n.t('readyCheck.decline')
        })

        decline?.focus()
        decline?.click()
        flush()
        await emit(LcuPaths.matchmaking.readyCheck, { playerResponse: 'Declined', state: 'InProgress', timer: 2 })
        await emit(LcuPaths.gameflow.phase, 'Lobby')
      } else {
        await reconnect()
      }

      await settle(400)
      expect(findDialog()).toBeNull()
    }

    test.each<{
      closing: 'click' | 'keyboard'
      key: string
      name: string
      rounds: boolean[][]
      startsWide: boolean
    }>([
      { closing: 'keyboard', key: OPTIONS, name: "Social's, without turning", rounds: [[]], startsWide: false },
      { closing: 'keyboard', key: OPTIONS, name: "Social's, turned and back", rounds: [[true, false]], startsWide: false },
      {
        closing: 'keyboard',
        key: OPTIONS,
        name: "Social's, turned and back, then again without turning",
        rounds: [[true, false], []],
        startsWide: false,
      },
      {
        closing: 'click',
        key: OPTIONS,
        name: "Social's, turned and back, closed with its button",
        rounds: [[true, false]],
        startsWide: false,
      },
      { closing: 'keyboard', key: OPTIONS, name: "Social's, turned upright", rounds: [[false]], startsWide: true },
      { closing: 'keyboard', key: OPTIONS, name: "Social's, turned sideways", rounds: [[true]], startsWide: false },
      {
        closing: 'keyboard',
        key: FRIEND,
        name: "Social's, turned and back, with a field",
        rounds: [[true, false]],
        startsWide: false,
      },
      { closing: 'keyboard', key: MEMBER, name: "the lobby's, without turning", rounds: [[]], startsWide: false },
      { closing: 'keyboard', key: MEMBER, name: "the lobby's beside Social, without turning", rounds: [[]], startsWide: true },
      { closing: 'keyboard', key: MEMBER, name: "the lobby's, turned sideways", rounds: [[true]], startsWide: false },
      {
        closing: 'click',
        key: MEMBER,
        name: "the lobby's, turned sideways, closed with its button",
        rounds: [[true]],
        startsWide: false,
      },
      { closing: 'keyboard', key: MEMBER, name: "the lobby's, turned upright", rounds: [[false]], startsWide: true },
      { closing: 'click', key: MEMBER, name: "the lobby's, turned and back", rounds: [[true, false]], startsWide: false },
      {
        closing: 'keyboard',
        key: MEMBER,
        name: "the lobby's beside Social, turned and back",
        rounds: [[false, true]],
        startsWide: true,
      },
      {
        closing: 'keyboard',
        key: MEMBER,
        name: "the lobby's, turned sideways, then again without turning",
        rounds: [[true], []],
        startsWide: false,
      },
    ])('takes the focus back, and then gives it to its button: $name', async ({ closing, key, rounds, startsWide }) => {
      function findSheet(): HTMLElement | undefined {
        return [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((dialog) => {
          return (
            [...dialog.querySelectorAll('h2, button')].some(({ textContent }) => {
              return textContent === i18n.t(key)
            }) && !dialog.querySelector(`button[aria-label="${i18n.t(key)}"]`)
          )
        })
      }

      function findOpener(): HTMLElement | null {
        return document.querySelector(`button[aria-label="${i18n.t(key)}"]`)
      }

      await openAt('/connected/lobby', { party: true, phase: 'Matchmaking', wide: startsWide })

      if (key !== MEMBER) {
        useUiStore.getState().setSocialOpen(true)
        flush()
        await settle(400)
      }

      findOpener()?.focus()
      findOpener()?.click()
      flush()
      await settle(400)

      for (const turns of rounds) {
        await interrupt(turns)
        expect(findSheet()?.contains(document.activeElement)).toBe(true)
        expect(readHidden()).toBeNull()
      }

      if (closing === 'click') {
        findSheet()
          ?.querySelector<HTMLElement>(`button[aria-label="${i18n.t('common.back')}"]`)
          ?.click()

        flush()
        await settle(400)
      } else {
        await pressEscape()
      }

      expect(findSheet()).toBeUndefined()
      expect(useUiStore.getState().isSocialOpen).toBe(key !== MEMBER)
      expect(document.activeElement).toBe(findOpener())
      expect(readHidden()).toBeNull()
    })

    test.each<[string, boolean, 'click' | 'keyboard']>([
      ['Social', false, 'keyboard'],
      ['Social', false, 'click'],
      ['a chat', true, 'keyboard'],
    ])("the lobby's takes it as the phone turns upright, and %s opens once it closes", async (_name, hasChat, closing) => {
      await openAt('/connected/lobby', { party: true, phase: 'Matchmaking' })
      findSocialButton()?.focus()
      findSocialButton()?.click()
      flush()
      await settle(400)

      if (hasChat) {
        await openChat(AHRI.id)
        await write('one sec')
      }

      await resize(true)
      await openMemberSheet()
      await interrupt([false])
      await expectOnlyMemberSheet()
      await closeMemberSheet(closing)
      await expectSocial(hasChat)
      await pressEscape()

      if (hasChat) {
        await expectSocial(false)
        await pressEscape()
      }

      expect(useUiStore.getState().isSocialOpen).toBe(false)
      expect(document.activeElement?.closest('main')).not.toBeNull()
      expect(readHidden()).toBeNull()
    })

    test('a chat turned and back gives it to Social', async () => {
      await openAt('/connected/lobby', { phase: 'Matchmaking' })
      await openChat(AHRI.id)
      await settle(400)
      await interrupt([true, false])
      expect(readField().closest('[role="dialog"]')?.contains(document.activeElement)).toBe(true)
      await pressEscape()
      expect(useUiStore.getState()).toMatchObject({ isSocialOpen: true, openChat: { open: false } })
      expect(findSearch()?.closest('[role="dialog"]')?.contains(document.activeElement)).toBe(true)
      expect(readHidden()).toBeNull()
    })
  })

  // From Social's own button, without a notice
  test.each<[string, boolean, 'click' | 'keyboard']>([
    ['Social', false, 'keyboard'],
    ['Social', false, 'click'],
    ['a chat', true, 'keyboard'],
    ['a chat', true, 'click'],
  ])("the lobby's sheet stays alone as the window narrows, and %s opens once it closes", async (_name, hasChat, closing) => {
    await openAt('/connected/lobby', { party: true, phase: 'Lobby' })
    findSocialButton()?.focus()
    findSocialButton()?.click()
    flush()
    await settle(400)

    if (hasChat) {
      await openChat(AHRI.id)
      await write('one sec')
    }

    await resize(true)
    await openMemberSheet()

    for (const wide of [false, true, false]) {
      await resize(wide)
    }

    await expectOnlyMemberSheet()
    expect(readHistorySocialLevel()).toBe(0)
    await closeMemberSheet(closing)
    await expectSocial(hasChat)
    await goBack()
    expect(useUiStore.getState()).toMatchObject({ isSocialOpen: hasChat, openChat: { open: false } })
    expect(readCurrentPath()).toBe('/connected/lobby')
  })
})
