import { LcuPaths, type LcuResult } from '@shoma/protocol-contract'
import { describe, expect, test, vi } from 'vitest'

import { useUiStore } from '@/core/state/ui-store'
import { Puuid, SummonerId } from '@/core/types/branded'
import { ChatInviteButton } from '@/features/social/components/chat-invite-button'
import { i18n } from '@/i18n'

import {
  BOT_PATH,
  click,
  createCustomLobby,
  createLobby,
  emit,
  findButton,
  findDialogFriend,
  FRIEND,
  getActiveTransport,
  hold,
  holdNextRead,
  interceptRequest,
  lobbyHarness,
  ME,
  openLobby,
  pickDialogFriend,
  readAlerts,
  readCalls,
  render,
  settle,
  setupLobbyHarness,
  typeIntoField,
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

async function enterRiotId(): Promise<void> {
  for (const [label, value] of [
    ['Game name', 'Ornn'],
    ['Tag line', 'LAN'],
  ] as const) {
    const input = [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input')].find((element) => {
      return [...(element.labels ?? [])].some(({ textContent }) => {
        return textContent?.includes(label)
      })
    })

    await typeIntoField(input, value)
  }
}

describe("a custom game's owner", () => {
  test('shows the localized practice tool title when the client echoes the default name', async () => {
    const lobby = createCustomLobby()

    await i18n.changeLanguage('es')

    await openLobby({
      ...lobby,
      gameConfig: { ...lobby.gameConfig, customLobbyName: 'Practice Tool', gameMode: 'PRACTICETOOL', queueId: 3140 },
    })

    expect(document.body.textContent).toContain('Herramienta de práctica')
  })

  test('leaves it only after confirming, even alone, and hears why it failed', async () => {
    await openLobby(createCustomLobby())
    await click('Leave lobby')
    expect(lobbyHarness.calls).toEqual([])
    expect(document.body.textContent).toContain('Leave the lobby?')

    lobbyHarness.replies.set(`DELETE ${LcuPaths.lobby.lobby}`, 500)
    await click('Leave')
    expect(readCalls()).toEqual([`DELETE ${LcuPaths.lobby.lobby}`])
    await settle(300)
    expect(readAlerts()).toEqual(['Failed to leave the lobby.'])
  })

  test('starts it straight away, without a search', async () => {
    await openLobby(createCustomLobby())
    await click('Start game')

    expect(readCalls()).toEqual([`POST ${LcuPaths.lobby.customStartChampSelect}`])
  })

  test('takes a bot out as the client does', async () => {
    await openLobby(createCustomLobby())
    await click('Remove Annie')

    expect(readCalls()).toEqual([`DELETE ${BOT_PATH}`])
  })

  test('has no way to take out a bot the client does not identify', async () => {
    await openLobby(createCustomLobby({ bots: [{ botUuid: undefined }] }))

    expect(document.body.textContent).toContain('Annie')
    expect(findButton('Remove Annie')).toBeUndefined()
  })

  test('invites while there is a seat', async () => {
    await openLobby(createCustomLobby())
    await click('Invite Player')
    expect(useUiStore.getState().isLobbyInviteOverlayOpen).toBe(true)
  })

  test.each([
    ['it is full', { isLobbyFull: true }, {}],
    ['its players are all it takes', { maxLobbySize: 1 }, {}],
    ['the client does not let them', {}, { allowedInviteOthers: false }],
  ])('cannot invite when %s', async (_name, gameConfig, me) => {
    const lobby = createCustomLobby({ me })

    await openLobby({ ...lobby, gameConfig: { ...lobby.gameConfig, ...gameConfig } })

    expect(findButton('Invite Player')?.disabled).toBe(true)
  })

  test('takes out the bot of the row, among others of its champion and in either team', async () => {
    const lobby = createCustomLobby({ bots: [{ gameName: 'Annie A' }, { botUuid: 'uuid-2', gameName: 'Annie B' }] })
    const customTeam100 = [ME, { botChampionId: 1, botId: 'Bot_1', botUuid: 'uuid-3', gameName: 'Annie C', isBot: true }]

    await openLobby({ ...lobby, gameConfig: { ...lobby.gameConfig, customTeam100 } })
    await click('Remove Annie B')
    await click('Remove Annie C')

    expect(readCalls()).toEqual([
      `DELETE ${LcuPaths.lobby.customBots}/Bot_1/uuid-2/200`,
      `DELETE ${LcuPaths.lobby.customBots}/Bot_1/uuid-3/100`,
    ])
  })

  test('keeps a bot the client would not take out, says so and can try again', async () => {
    await openLobby(createCustomLobby())
    lobbyHarness.replies.set(`DELETE ${BOT_PATH}`, 500)
    await click('Remove Annie')

    expect(document.body.textContent).toContain('Something went wrong.')
    expect(findButton('Remove Annie')?.disabled).toBe(false)

    lobbyHarness.replies.clear()
    await click('Remove Annie')
    expect(readCalls()).toEqual([`DELETE ${BOT_PATH}`, `DELETE ${BOT_PATH}`])
  })

  test('closes the teams once it starts, and opens them again if it did not', async () => {
    await openLobby(createCustomLobby())
    lobbyHarness.replies.set(`POST ${LcuPaths.lobby.customStartChampSelect}`, 500)
    await click('Start game')
    expect(findButton('Remove Annie')?.disabled).toBe(false)

    lobbyHarness.replies.clear()
    await click('Start game')
    expect(findButton('Remove Annie')?.disabled).toBe(true)
    expect(findButton('Start game')?.disabled).toBe(true)
  })
})

test("a custom game's guest has none of the owner's tools", async () => {
  await openLobby(
    createCustomLobby({ me: { allowedInviteOthers: false, isLeader: false }, members: [{ ...FRIEND, isLeader: true }] }),
  )

  expect(findButton('Remove Annie')).toBeUndefined()
  expect(findButton('Invite Player')?.disabled).toBe(true)
  expect(findButton('Start game')?.disabled).toBe(true)
  await click('Leave lobby')
  expect(lobbyHarness.calls).toEqual([])
  expect(document.body.textContent).toContain('Leave the lobby?')
})

describe('what was asked for in one lobby is not done in another', () => {
  const PARTY = { partyId: 'A' }
  const FRIENDS = [
    { availability: 'chat', gameName: 'Braum', gameTag: 'LAN', id: 'braum@pvp', puuid: 'braum', summonerId: 2 },
    { availability: 'chat', gameName: 'Caitlyn', gameTag: 'LAN', id: 'caitlyn@pvp', puuid: 'caitlyn', summonerId: 3 },
  ]
  const LEAVE = `DELETE ${LcuPaths.lobby.lobby}`
  const INVITE = `POST ${LcuPaths.lobby.invitations}`

  test('a leave asked in one lobby', async () => {
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Leave lobby')
    await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(), partyId: 'B' })
    await settle(300)
    expect(findButton('Leave')).toBeUndefined()

    // Neither when the client moved on without the event being here yet
    await click('Leave lobby')
    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, { ...createCustomLobby(), partyId: 'C' })
    await click('Leave')
    expect(lobbyHarness.calls).toEqual([])
  })

  test.each([
    ['another lobby', { ...createCustomLobby(), partyId: 'B' }, []],
    ["another account's", { ...createCustomLobby({ me: { summonerId: 10 } }), ...PARTY }, []],
    ['the same lobby', { ...createCustomLobby(), ...PARTY }, [LEAVE]],
  ])('a leave, with %s heard of while the client answers', async (_name, lobby, sent) => {
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Leave lobby')

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    await click('Leave')
    expect(lobbyHarness.calls).toEqual([])
    await emit(LcuPaths.lobby.lobby, lobby)
    await release()

    expect(readCalls()).toEqual(sent)
  })

  test('a leave in the same lobby goes through', async () => {
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Leave lobby')
    await emit(LcuPaths.lobby.lobby, { ...createCustomLobby({ bots: [] }), ...PARTY })
    await click('Leave')
    expect(readCalls()).toEqual([LEAVE])
  })

  test('nor is it stopped by another queue in the same party', async () => {
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Leave lobby')

    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, {
      ...createLobby({ gameMode: 'ARAM', mapId: 12, queueId: 450 }),
      ...PARTY,
    })

    await click('Leave')
    expect(readCalls()).toEqual([LEAVE])
  })

  async function openInvites(lobby: object): Promise<void> {
    lobbyHarness.transport.setState(LcuPaths.social.friends, FRIENDS)
    lobbyHarness.transport.setState(LcuPaths.lobby.invitations, [{ invitationId: '1', state: 'Pending', toSummonerId: 3 }])
    await openLobby(lobby)
    await click('Invite Player')
  }

  test('invites who was picked, and leaves out who already has an invitation', async () => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    expect(findDialogFriend('Caitlyn')).toBeUndefined()
    await pickDialogFriend('Braum')
    await click('Send invites')

    expect(lobbyHarness.calls).toEqual([{ body: [{ toSummonerId: 2 }], path: INVITE }])
  })

  test('keeps folded folders and the focused friend through a presence refresh', async () => {
    const friends = FRIENDS.map((friend) => {
      return { ...friend, groupId: friend.summonerId === 2 ? 'Team' : 'Others' }
    })

    lobbyHarness.transport.setState(LcuPaths.social.friends, friends)
    await openLobby({ ...createCustomLobby(), ...PARTY })
    await click('Invite Player')
    await click('Others')

    const braum = findDialogFriend('Braum')

    braum?.focus()
    expect(document.activeElement).toBe(braum)

    await emit(
      LcuPaths.social.friends,
      friends.map((friend) => {
        return { ...friend, availability: 'away' }
      }),
    )

    expect(findButton('Others')?.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(braum)
    expect(findDialogFriend('Braum')).toBe(braum)
  })

  test.each([
    ['they came in', { members: [{ ...FRIEND, summonerId: 2 }] }],
    ['the client took the permission away', { me: { allowedInviteOthers: false } }],
  ])('has no one to send it to once %s', async (_name, change) => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    await pickDialogFriend('Braum')
    await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(change), ...PARTY })

    expect(findButton('Send invites')?.disabled).toBe(true)
  })

  test.each([
    ['another lobby', { partyId: 'B' }, {}],
    ['a lobby that is full', PARTY, { isLobbyFull: true }],
  ])('sends nothing into %s the phone has not heard of yet', async (_name, party, gameConfig) => {
    const lobby = createCustomLobby()

    await openInvites({ ...lobby, ...PARTY })
    await pickDialogFriend('Braum')

    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, {
      ...lobby,
      ...party,
      gameConfig: { ...lobby.gameConfig, ...gameConfig },
    })

    await click('Send invites')

    expect(lobbyHarness.calls).toEqual([])
  })

  describe.each([
    ['the search', LcuPaths.matchmaking.search],
    ['who was invited', LcuPaths.lobby.invitations],
    ['the lobby', LcuPaths.lobby.lobby],
  ])('an invitation held while the client is asked for %s', (_name, path) => {
    test.each([
      ['is not sent into another lobby', { partyId: 'B' }, 0],
      ['is sent in the same one', PARTY, 1],
    ])('%s', async (_result, party, sent) => {
      await openInvites({ ...createCustomLobby(), ...PARTY })
      await pickDialogFriend('Braum')

      const release = hold(`GET ${path}`)

      await click('Send invites')
      expect(lobbyHarness.calls).toEqual([])
      await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(), ...party })
      await release()

      expect(lobbyHarness.calls).toHaveLength(sent)
    })
  })

  test('an invitation sees the lobby the client moved to while it was asked for the rest, without its event', async () => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    await pickDialogFriend('Braum')

    const release = hold(`GET ${LcuPaths.matchmaking.search}`)

    await click('Send invites')
    lobbyHarness.transport.setState(LcuPaths.lobby.lobby, { ...createCustomLobby(), partyId: 'B' })
    await release()

    expect(lobbyHarness.calls).toEqual([])
  })

  const original = { ...createCustomLobby(), ...PARTY }
  const replacement = { ...createCustomLobby(), partyId: 'B' }

  test.each([
    { change: 'another party', lobby: replacement },
    { change: 'another account', lobby: { ...createCustomLobby({ me: { summonerId: 10 } }), ...PARTY } },
    { change: 'the original party', lobby: original, sendBoth: true },
    { change: 'another party followed by a stale lobby read', lobby: replacement, stale: true },
    { change: 'another party during the second permission check', lobby: replacement, secondCheck: true, stale: true },
  ])('a mixed invitation finds $change', async ({ lobby, secondCheck, sendBoth, stale }) => {
    await openInvites(original)
    await pickDialogFriend('Braum')
    await enterRiotId()
    lobbyHarness.transport.setState(LcuPaths.summoner.summonersByName('Ornn#LAN'), { summonerId: 5 })

    const release = secondCheck ? holdNextRead(LcuPaths.matchmaking.search, 2) : hold(INVITE)
    const friend = { body: [{ toSummonerId: 2 }], path: INVITE }

    await click('Send invites')
    expect(lobbyHarness.calls).toEqual([friend])
    await emit(LcuPaths.lobby.lobby, lobby)

    if (stale) {
      lobbyHarness.transport.setState(LcuPaths.lobby.lobby, original)
    }

    await release()
    expect(lobbyHarness.calls).toEqual(sendBoth ? [friend, { body: [{ toSummonerId: 5 }], path: INVITE }] : [friend])
  })

  test.each([
    ['is sent by Riot ID', PARTY, 1],
    ['is not when the lobby changes while the client looks them up', { partyId: 'B' }, 0],
  ])('an invitation %s', async (_name, party, sent) => {
    await openInvites({ ...createCustomLobby(), ...PARTY })

    const lookup = LcuPaths.summoner.summonersByName('Ornn#LAN')

    lobbyHarness.transport.setState(lookup, { summonerId: 5 })

    interceptRequest(async (next, { body, method, path }): Promise<LcuResult> => {
      if (path === lookup) {
        lobbyHarness.transport.setState(LcuPaths.lobby.lobby, { ...createCustomLobby(), ...party })
      }

      return next(path, method, body)
    })

    await enterRiotId()
    await click('Send invites')
    expect(lobbyHarness.calls).toHaveLength(sent)
  })

  test('closes the invitations when the lobby changes', async () => {
    await openInvites({ ...createCustomLobby(), ...PARTY })
    await pickDialogFriend('Braum')
    await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(), partyId: 'B' })

    expect(useUiStore.getState().isLobbyInviteOverlayOpen).toBe(false)
  })

  describe("the chat's button", () => {
    const BRAUM = {
      group: '',
      iconId: 1,
      id: Puuid('braum@pvp'),
      name: 'Braum#LAN',
      status: 'online' as const,
      summonerId: SummonerId(2),
    }

    async function openChat(lobby: object): Promise<void> {
      lobbyHarness.transport.setState(LcuPaths.lobby.lobby, lobby)
      lobbyHarness.transport.setState(LcuPaths.lobby.invitations, [])

      await render(() => {
        return <ChatInviteButton friend={BRAUM} />
      })
    }

    test("isn't there without the client's permission, which the local member's own data says", async () => {
      await openChat(createCustomLobby({ me: { allowedInviteOthers: false } }))
      expect(findButton('Invite to lobby')).toBeUndefined()

      const lobby = createCustomLobby()

      await emit(LcuPaths.lobby.lobby, { ...lobby, localMember: { ...lobby.localMember, allowedInviteOthers: false } })
      expect(findButton('Invite to lobby')).toBeUndefined()

      await emit(LcuPaths.lobby.lobby, lobby)
      await click('Invite to lobby')
      expect(readCalls()).toEqual([INVITE])
    })

    test.each([
      ['another lobby', { partyId: 'B' }, 0],
      ['the same lobby', PARTY, 1],
    ])('with %s heard of while the client answers', async (_name, party, sent) => {
      await openChat({ ...createCustomLobby(), ...PARTY })

      const release = hold(`GET ${LcuPaths.matchmaking.search}`)

      await click('Invite to lobby')
      expect(lobbyHarness.calls).toEqual([])
      await emit(LcuPaths.lobby.lobby, { ...createCustomLobby(), ...party })
      await release()

      expect(lobbyHarness.calls).toHaveLength(sent)
      expect(document.body.textContent?.includes('Failed to invite player.')).toBe(sent === 0)
    })

    test.each(['Pending', 'Requested', 'OnHold', 'Accepted', 'Joined'])(
      'has nothing to send while theirs is %s',
      async (state) => {
        await openChat({ ...createCustomLobby(), ...PARTY })
        expect(findButton('Invite to lobby')?.disabled).toBe(false)

        const invites = [{ invitationId: '1', state, toSummonerId: 2 }]

        // Not heard of here yet: it neither sends another nor says it did
        lobbyHarness.transport.setState(LcuPaths.lobby.invitations, invites)
        await click('Invite to lobby')
        expect(lobbyHarness.calls).toEqual([])
        expect(document.body.textContent).not.toContain('Braum')

        await emit(LcuPaths.lobby.invitations, invites)
        expect(findButton('Invite to lobby')).toBeUndefined()
      },
    )

    test.each(['Declined', 'Kicked'])('sends another when theirs is %s', async (state) => {
      await openChat({ ...createCustomLobby(), ...PARTY })
      await emit(LcuPaths.lobby.invitations, [{ invitationId: '1', state, toSummonerId: 2 }])
      await click('Invite to lobby')

      expect(readCalls()).toEqual([INVITE])
      expect(document.body.textContent).toContain('Braum')
    })

    test('sends nothing once the permission is gone', async () => {
      await openChat(createCustomLobby())
      lobbyHarness.transport.setState(LcuPaths.lobby.lobby, createCustomLobby({ me: { allowedInviteOthers: false } }))
      await click('Invite to lobby')

      expect(lobbyHarness.calls).toEqual([])
      expect(document.body.textContent).toContain('Failed to invite player.')
    })
  })
})
