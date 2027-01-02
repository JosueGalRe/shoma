import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { onlineManager } from '@tanstack/solid-query'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { useNavigationStore } from '@/core/navigation'
import { useRelayStore } from '@/core/state/relay-store'
import { useUiStore } from '@/core/state/ui-store'
import { i18n } from '@/i18n'

import {
  AHRI,
  answerSend,
  BRAUM,
  closeLostModal,
  connectedHarness,
  emit,
  findDialog,
  findSearch,
  flushMicrotasks,
  goBack,
  goForward,
  installConnectedLayoutHooks,
  loseConnection,
  openAt,
  openChat,
  openSocial,
  readCurrentPath,
  readField,
  readHistorySocialLevel,
  readLevels,
  readScreen,
  reconnect,
  resize,
  SESSION,
  settle,
  signInto,
  submit,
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

describe('chat drafts', () => {
  beforeEach(async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })
    await openChat(AHRI.id)
  })

  test('a presence refresh preserves scroll until a new message arrives', async () => {
    const path = LcuPaths.social.conversationMessages(AHRI.id)
    const message = { body: 'hello', fromPuuid: 'ahri', id: '1', timestamp: 1, type: 'chat' }

    await emit(path, [message])

    const list = readField().closest('[role="dialog"]')?.querySelector('ol')?.parentElement

    if (!list) {
      throw new Error('No chat message list')
    }

    Object.defineProperty(list, 'scrollHeight', { value: 600 })
    list.scrollTop = 120
    list.dispatchEvent(new Event('scroll'))
    await emit(LcuPaths.social.friends, [{ ...AHRI, availability: 'away' }, BRAUM])
    expect(list.scrollTop).toBe(120)

    await emit(path, [message, { ...message, body: 'again', id: '2' }])
    expect(list.scrollTop).toBe(600)
  })

  test('each chat keeps its own, from the first frame', async () => {
    await write('for Ahri')

    // Right at the commit that names Braum, before anything else runs
    useUiStore.getState().setOpenChat({ id: BRAUM.id, kind: 'friend', open: true })
    flush()
    expect(readField().value).toBe('')
    expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)

    await write('for Braum')
    await openChat(AHRI.id)
    expect(readField().value).toBe('for Ahri')

    await submit()
    expect(connectedHarness.sends).toMatchObject([{ body: 'for Ahri', path: expect.stringContaining('ahri') }])
    await answerSend(0)
    expect(readField().value).toBe('')
    await openChat(BRAUM.id)
    expect(readField().value).toBe('for Braum')
  })

  test('a sent message only takes its own text, even with Social closed', async () => {
    await write('hello')
    await submit()
    await submit()
    expect(connectedHarness.sends).toHaveLength(1)

    // Another chat doesn't wait for it
    await openChat(BRAUM.id)
    await write('hello')
    await submit()
    expect(connectedHarness.sends).toHaveLength(2)

    useUiStore.getState().setSocialOpen(false)
    flush()
    await settle()
    await answerSend(0)
    await openChat(AHRI.id)
    expect(readField().value).toBe('')
    await openChat(BRAUM.id)
    expect(readField().value).toBe('hello')
    await write('hello again')
    await answerSend(1)
    expect(readField().value).toBe('hello again')
  })

  test('a failed message stays written', async () => {
    await write('hello')
    await submit()
    await answerSend(0, 500)

    expect(readField().value).toBe('hello')
    expect(document.body.textContent).toContain(i18n.t('social.chat.failed'))
  })

  test('they outlive a lost connection, not the session nor the account', async () => {
    await write('hello')
    useRelayStore.getState().lose('pc')
    flush()
    useRelayStore.getState().setConnected()
    flush()
    await settle()
    expect(readField().value).toBe('hello')

    await signInto('other')
    expect(readField().value).toBe('')
    await signInto('me')
    expect(readField().value).toBe('hello')

    useRelayStore.getState().disconnect()
    useRelayStore.getState().connect('111111')
    useRelayStore.getState().setConnected()
    flush()
    expect(readField().value).toBe('')
  })

  test('back from a lost connection, shows and sends nothing until the client says whose it is', async () => {
    await write('secret')
    useRelayStore.getState().lose('client-closed')
    flush()
    expect(readField().value).toBe('')
    expect(readField().disabled).toBe(true)

    connectedHarness.transport.setState(LcuPaths.summoner.currentSummoner, {
      gameName: 'other',
      puuid: 'other',
      summonerId: 10,
    })

    connectedHarness.delays.set(LcuPaths.summoner.currentSummoner, 60)
    useRelayStore.getState().setConnected()
    flush()
    expect(readField().value).toBe('')
    await settle(20)
    expect(readField().value).toBe('')
    expect(readField().disabled).toBe(true)
    await submit()
    expect(connectedHarness.sends).toEqual([])

    await settle(100)
    expect(readField().value).toBe('')
    expect(readField().disabled).toBe(false)
  })

  test("the last account's messages don't show under the next one", async () => {
    const path = LcuPaths.social.conversationMessages(AHRI.id)

    await emit(path, [{ body: 'old secret', fromPuuid: 'ahri', id: '1', timestamp: 1, type: 'chat' }])
    await openChat(AHRI.id)
    expect(document.body.textContent).toContain('old secret')

    useRelayStore.getState().lose('client-closed')
    flush()

    connectedHarness.transport.setState(LcuPaths.summoner.currentSummoner, {
      gameName: 'other',
      puuid: 'other',
      summonerId: 10,
    })

    connectedHarness.transport.setState(path, [])
    connectedHarness.delays.set(path, 100)
    useRelayStore.getState().setConnected()
    flush()
    expect(document.body.textContent).not.toContain('old secret')
    await settle(50)
    expect(document.body.textContent).not.toContain('old secret')
  })

  test('without an identity it waits, and works as soon as the client says it', async () => {
    connectedHarness.transport.setState(LcuPaths.summoner.currentSummoner, null, 404)
    useRelayStore.getState().lose('client-closed')
    flush()
    useRelayStore.getState().setConnected()
    flush()
    await settle()
    expect(readField().disabled).toBe(true)

    await emit(LcuPaths.summoner.currentSummoner, { gameName: 'Me', puuid: 'me', summonerId: 9 })
    expect(readField().disabled).toBe(false)
  })

  test('the same text written again while the first is on its way stays', async () => {
    await write('ok')
    await submit()
    await write('')
    await write('ok')
    await answerSend(0)

    expect(readField().value).toBe('ok')
  })

  test('a friend in a group listed first is written to in private', async () => {
    const group = { id: 'team@muc', participants: [{ id: AHRI.id }, { id: 'me@pvp' }], type: 'clash' }

    await emit(LcuPaths.social.conversations, [group, { id: AHRI.id, participants: [], type: 'chat' }])
    await write('private')
    await submit()
    // The list changes while it is on its way: it still goes where it was sent
    await emit(LcuPaths.social.conversations, [group])
    await answerSend(0)
    await write('private too')
    await submit()
    await settle()

    expect(
      connectedHarness.sends.map(({ path }) => {
        return path
      }),
    ).toEqual([LcuPaths.social.conversationMessages(AHRI.id), LcuPaths.social.conversationMessages(AHRI.id)])
  })

  test("offline it fails at once, and doesn't leave later", async () => {
    connectedHarness.transport.request = async () => {
      throw new Error('disconnected')
    }

    onlineManager.setOnline(false)
    await write('later')
    await submit()
    await settle()
    onlineManager.setOnline(true)

    expect(document.body.textContent).toContain(i18n.t('social.chat.failed'))
    expect(readField().value).toBe('later')
  })

  test("another account without losing the connection takes none of the last one's chat", async () => {
    const path = LcuPaths.social.conversationMessages(AHRI.id)

    await emit(path, [{ body: 'old secret', fromPuuid: 'ahri', id: '1', timestamp: 1, type: 'chat' }])
    await write('mine')
    expect(document.body.textContent).toContain('old secret')

    connectedHarness.delays.set(path, 60)
    // One more read of the last account is still on its way
    await emit(`${path}/2`, {})
    connectedHarness.transport.setState(path, [{ body: 'new talk', fromPuuid: 'ahri', id: '3', timestamp: 1, type: 'chat' }])

    connectedHarness.transport.emitUpdate(LcuPaths.summoner.currentSummoner, {
      gameName: 'other',
      puuid: 'other',
      summonerId: 10,
    })

    flush()
    expect(document.body.textContent).not.toContain('old secret')
    expect(readField().value).toBe('')
    await settle(50)
    expect(document.body.textContent).not.toContain('old secret')
    await settle(100)
    expect(document.body.textContent).toContain('new talk')
    expect(readField().disabled).toBe(false)

    await write('hers')
    await submit()
    expect(connectedHarness.sends).toHaveLength(1)
  })

  test("a late answer about the last account doesn't bring it back", async () => {
    await write('mine')
    connectedHarness.delays.set(LcuPaths.summoner.currentSummoner, 60)
    void connectedHarness.queryClient.invalidateQueries({ queryKey: ['lcu', 'summoner'] })
    await flushMicrotasks()
    await emit(LcuPaths.summoner.currentSummoner, { gameName: 'other', puuid: 'other', summonerId: 10 })
    await settle(100)

    expect(readField().value).toBe('')
  })

  test.each([
    [
      'the account changes',
      () => {
        connectedHarness.transport.emitUpdate(LcuPaths.summoner.currentSummoner, {
          gameName: 'other',
          puuid: 'other',
          summonerId: 10,
        })
      },
    ],
    [
      'the connection drops and another account is back',
      () => {
        useRelayStore.getState().lose('client-closed')

        connectedHarness.transport.setState(LcuPaths.summoner.currentSummoner, {
          gameName: 'other',
          puuid: 'other',
          summonerId: 10,
        })

        useRelayStore.getState().setConnected()
      },
    ],
    [
      'the player signs out',
      () => {
        connectedHarness.transport.emitUpdate(LcuPaths.summoner.currentSummoner, null, 404)
      },
    ],
  ])("a first message doesn't leave if %s while its conversation opens", async (_case, change) => {
    await emit(LcuPaths.social.conversations, [])
    await write('mine')
    connectedHarness.delays.set(LcuPaths.social.conversations, 60)
    await submit()
    change()
    await flushMicrotasks()
    await settle(150)

    expect(connectedHarness.sends).toEqual([])
  })

  test("writes to the friend's own chat as the client lists it, without participants", async () => {
    await emit(LcuPaths.social.conversations, [
      { id: 'team@muc', type: 'clash' },
      { id: AHRI.id, type: 'chat' },
    ])

    await write('private')
    await submit()

    expect(connectedHarness.sends[0]?.path).toBe(LcuPaths.social.conversationMessages(AHRI.id))
  })
})

describe('Back closes one level of Social at a time', () => {
  test('the chat, then Social, then the screen', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
    await openSocial()
    await openChat(AHRI.id)
    await write('one sec')

    await goBack()
    expect(readLevels()).toEqual({ chat: false, social: true })
    await goBack()
    expect(readLevels()).toEqual({ chat: false, social: false })
    expect(readScreen()).toBe('create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')

    await openChat(AHRI.id)
    expect(readField().value).toBe('one sec')
  })

  test('its own arrows leave nothing behind for Back', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
    await openSocial()
    await openChat(AHRI.id)

    for (const levels of [
      { chat: false, social: true },
      { chat: false, social: false },
    ]) {
      const back = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button[aria-label="Back"]')].at(-1)

      back?.click()
      flush()
      await settle(400)
      expect(readLevels()).toEqual(levels)
    }

    expect(readCurrentPath()).toBe('/connected/create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test('beside the screens, the chat and then the screen', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide: true })
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
    await settle()
    await goBack()
    expect(readLevels().chat).toBe(false)
    expect(readScreen()).toBe('create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test('after a match closed them, Back leaves champ select at once', async () => {
    await openAt('/connected/lobby')
    await openSocial()
    await openChat(AHRI.id)
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    expect(readScreen()).toBe('champ-select')

    await goBack()
    expect(readScreen()).toBe('lobby')
    expect(readLevels()).toEqual({ chat: false, social: false })
  })

  test.each([
    ['over the screens', false],
    ['beside the screens', true],
  ])('a match takes the place of the screen under them (%s)', async (_layout, wide) => {
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide })
    await openSocial()
    await openChat(AHRI.id)
    await emit(LcuPaths.champSelect.session, SESSION)
    await emit(LcuPaths.gameflow.phase, 'ChampSelect')
    await settle(100)
    expect(readScreen()).toBe('champ-select')
    // Beside the screens the chat stays, and has its own Back
    expect(readLevels().chat).toBe(wide)

    if (wide) {
      await goBack()
      expect(readLevels().chat).toBe(false)
      expect(readScreen()).toBe('champ-select')
    }

    await goBack()
    expect(readScreen()).toBe('lobby')
    await goForward()
    expect(readScreen()).toBe('champ-select')
    expect(readLevels().chat).toBe(false)
  })

  test('a chat keeps its place and its Back through the two layouts', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide: true })
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
    await settle()
    await resize(false)
    expect(readLevels()).toEqual({ chat: true, social: true })
    await goBack()
    expect(readLevels()).toEqual({ chat: false, social: true })

    await openChat(AHRI.id)
    await resize(true)
    expect(readLevels().chat).toBe(true)
    await goBack()
    expect(readLevels().chat).toBe(false)
    expect(readScreen()).toBe('create-lobby')
    await goBack()
    expect(readScreen()).toBe('lobby')
  })

  test('closed and opened again before the browser went back, it stays open with its level', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
    await openSocial()
    useUiStore.getState().setSocialOpen(false)
    flush()
    useUiStore.getState().setSocialOpen(true)
    flush()
    await settle(100)
    expect(readLevels().social).toBe(true)

    await goBack()
    expect(readLevels().social).toBe(false)
    expect(readScreen()).toBe('create-lobby')
  })

  test.each([
    ['', false],
    [', with a match starting in it', true],
  ])('a chat beside the screens goes along to the next one, and Back closes it first%s', async (_name, hasMatch) => {
    await openAt('/connected/lobby', { phase: 'Lobby', wide: true })
    useUiStore.getState().setOpenChat({ id: AHRI.id, kind: 'friend', open: true })
    flush()
    await settle()
    useNavigationStore.getState().pushScreen({ screen: 'create-lobby' })
    flush()
    await settle(60)
    expect(readLevels().chat).toBe(true)

    await goBack()
    expect(readLevels().chat).toBe(false)
    expect(readScreen()).toBe('create-lobby')

    if (hasMatch) {
      await emit(LcuPaths.champSelect.session, SESSION)
      await emit(LcuPaths.gameflow.phase, 'ChampSelect')
      expect(readScreen()).toBe('champ-select')
    }

    await goBack()
    expect(readScreen()).toBe('lobby')
    expect(readLevels().chat).toBe(false)

    // Forward gets there again, past the chat that was open in between
    await goForward()
    expect(readScreen()).toBe(hasMatch ? 'champ-select' : 'create-lobby')
    expect(readLevels().chat).toBe(false)
    expect(readHistorySocialLevel()).toBe(0)

    const currentPath = readCurrentPath()

    await settle(100)
    expect(readCurrentPath()).toBe(currentPath)

    // Its own closed chat is ahead, with nothing after it
    await goForward()
    expect(readCurrentPath()).toBe(currentPath)
    expect(readHistorySocialLevel()).toBe(0)

    await goBack()
    expect(readScreen()).toBe('lobby')
  })
})

describe('the lost connection notice', () => {
  test.each<{ disconnected: string; language: string; name: string; wide: boolean }>([
    {
      disconnected: 'Disconnected. Your friends will be back when the connection is.',
      language: 'en',
      name: 'beside the screens',
      wide: true,
    },
    {
      disconnected: 'Sin conexión. Tus amigos volverán cuando vuelva la conexión.',
      language: 'es',
      name: 'over the screens',
      wide: false,
    },
  ])('blocks everything until closed, then Social is disconnected ($name)', async ({ disconnected, language, wide }) => {
    await i18n.changeLanguage(language)
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide })
    useUiStore.getState().setSocialOpen(true)
    flush()
    await settle()
    expect(findSearch()?.closest('[inert]')).toBeNull()

    loseConnection()
    await settle()
    expect(findDialog()?.closest('[inert]')).toBeNull()
    expect(findDialog()?.closest('[data-overlays]')).toBeNull()
    expect(findSearch()?.closest('[inert]')).not.toBeNull()
    expect(document.querySelector('main')?.closest('[inert]')).not.toBeNull()
    // Nothing says there are no friends
    expect(document.body.textContent).not.toContain(i18n.t('social.empty'))

    await closeLostModal()
    expect(findDialog()).toBeNull()
    expect(findSearch()?.closest('[inert]')).toBeNull()
    expect(findSearch()?.disabled).toBe(true)
    expect(document.body.textContent).toContain(disconnected)
    expect(document.body.textContent).not.toContain(i18n.t('social.empty'))

    await reconnect()
    expect(findSearch()?.disabled).toBe(false)
    expect(document.body.textContent).toContain('Ahri')

    // The next one blocks again
    loseConnection()
    await settle()
    expect(findDialog()).not.toBeNull()
    expect(findSearch()?.closest('[inert]')).not.toBeNull()
  })

  test.each([
    ['narrower', true],
    ['wider', false],
  ])('still blocks everything in a window made %s', async (_name, wide) => {
    await openAt('/connected/create-lobby', { phase: 'Lobby', wide })
    await openChat(AHRI.id)
    loseConnection()
    await settle()
    await resize(!wide)

    expect(findSearch()?.closest('[inert]')).not.toBeNull()
    expect(readField().closest('[inert]')).not.toBeNull()
    expect(document.querySelector('main')?.closest('[inert]')).not.toBeNull()
    expect(findDialog()?.closest('[inert]')).toBeNull()
    expect(findDialog()?.closest('[aria-hidden="true"]')).toBeNull()
    expect(findDialog()?.contains(document.activeElement)).toBe(true)

    await reconnect()
    await settle(300)
    expect(findDialog()).toBeNull()
    expect(readField().closest('[inert], [aria-hidden="true"]')).toBeNull()
  })

  test('closing it closes the chat, keeps its draft, and Back still goes one level at a time', async () => {
    await openAt('/connected/create-lobby', { phase: 'Lobby' })
    await openChat(AHRI.id)
    await write('one sec')
    loseConnection()
    await closeLostModal()
    expect(useUiStore.getState()).toMatchObject({ isSocialOpen: true, openChat: { open: false } })

    await goBack()
    expect(useUiStore.getState().isSocialOpen).toBe(false)
    expect(readScreen()).toBe('lobby')

    await reconnect()
    await openChat(AHRI.id)
    expect(readField().value).toBe('one sec')
  })

  test('back on its own, it unblocks without closing the chat', async () => {
    await openAt('/connected/lobby', { phase: 'Lobby' })
    await openChat(AHRI.id)
    loseConnection()
    await settle()
    await reconnect()
    await settle(300)

    expect(findDialog()).toBeNull()
    expect(readField().closest('[inert]')).toBeNull()
  })
})
