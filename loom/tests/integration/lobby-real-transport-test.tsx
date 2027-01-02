import { type JSX, Show } from '@solidjs/web'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test, vi } from 'vitest'

import { champSelectSessionDescriptor, gameflowSessionDescriptor } from '@/core/lcu/queries'
import { useChampSelect } from '@/features/champ-select'
import { TurnNotifications } from '@/features/champ-select/components/turn-notifications'
import { useGameflowNavigation } from '@/features/gameflow/hooks/use-gameflow-navigation'
import { isRecord } from '@/lib/type-guards'
import { RunesPanel } from '@/screens/champ-select/components/runes-panel'
import { QuickPlayScreen } from '@/screens/quick-play/quick-play-screen'

import {
  click,
  clickInSheet,
  connectRealTransport,
  createAramGameflow,
  createChampSelectSession,
  createCustomLobby,
  createSwiftLobby,
  emit,
  FRIEND,
  getActiveTransport,
  hold,
  HOW,
  lobbyHarness,
  openLobby,
  openScreen,
  pickBraumFromInviteSheet,
  pressOption,
  readCalls,
  READY,
  render,
  RUNES,
  SEARCH,
  settle,
  setupLobbyHarness,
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

describe('over the real transport, whose first read of what it observes comes late', () => {
  const PARTY = { partyId: 'A' }
  const CUSTOM = { ...createCustomLobby(), ...PARTY }
  const SWIFT = createSwiftLobby({ isLeader: true })
  const SWIFT_LOBBY = { ...SWIFT, members: [SWIFT.localMember, { ...FRIEND, memberData: { isPlayerReady: 'true' } }], ...PARTY }
  const PENALTY = { errors: [{ errorType: 'QUEUE_DODGER', penaltyTimeRemaining: 90 }], searchState: 'Canceled' }
  const PAGE = {
    id: 7,
    isActive: true,
    isEditable: true,
    name: 'Mine',
    order: 0,
    primaryStyleId: 8000,
    selectedPerkIds: [8010],
    subStyleId: 8400,
  }
  const SLOTS = `PUT ${LcuPaths.lobby.localMemberPlayerSlots}`
  const RUNES_SENT = [
    `PUT ${LcuPaths.perks.page(7)}`,
    `PUT ${LcuPaths.perks.currentPage}`,
    `PATCH ${LcuPaths.champSelect.mySelection}`,
  ]

  const mounts = ['panel', 'concurrent', 'layout first'] as const

  async function openRunes(mount: (typeof mounts)[number] = 'panel'): Promise<void> {
    function renderScreen(Screen: () => JSX.Element) {
      if (mount === 'panel') {
        return render(Screen)
      }

      lobbyHarness.transport.mockGameflowPhase('ChampSelect')

      return render(() => {
        const { phase } = useGameflowNavigation()

        return (
          <>
            <TurnNotifications />

            <Show when={mount === 'concurrent' || phase() === 'ChampSelect'}>
              <Screen />
            </Show>
          </>
        )
      }, '/connected/champ-select')
    }

    lobbyHarness.transport.setState(LcuPaths.perks.pages, [PAGE])
    lobbyHarness.transport.setState(LcuPaths.perks.currentPage, PAGE)
    lobbyHarness.transport.setState(LcuPaths.champSelect.session, createChampSelectSession({ championId: 103 }))
    lobbyHarness.transport.setState(LcuPaths.gameflow.session, createAramGameflow(false))

    lobbyHarness.transport.setState(RUNES, [
      {
        keystone: { id: 8010 },
        perks: [{ id: 8010 }],
        primaryPerkStyleId: 8000,
        secondaryPerkStyleId: 8400,
        summonerSpellIds: [4, 32],
      },
    ])

    await renderScreen(() => {
      const champSelect = useChampSelect()

      return <RunesPanel actionSlot={null} champSelect={champSelect} />
    })

    await click('Recommender')
  }

  describe.each(mounts)('session snapshot with layout observers: %s', (mount) => {
    test.each(['during', 'after'])('a snapshot arriving %s the private read cannot reopen runes', async (when) => {
      const { path, queryKey } = champSelectSessionDescriptor

      connectRealTransport()

      const releaseSnapshot = hold(`GET ${path} #2`)

      await openRunes(mount)
      expect(lobbyHarness.reads.get(path)).toBe(2)
      expect(lobbyHarness.queryClient.getQueryData(queryKey)).toMatchObject({ queueId: 450 })
      expect(document.querySelector('[aria-label="Edit Mine"]')).not.toBeNull()

      const version = lobbyHarness.queryClient.getQueryState(queryKey)?.dataUpdateCount ?? 0
      const releasePrivate = when === 'during' ? hold(`GET ${path} #3`) : undefined

      lobbyHarness.transport.setState(path, { ...createChampSelectSession({ championId: 103 }), queueId: 2400 })
      await clickInSheet('Confirm')
      expect(lobbyHarness.reads.get(path)).toBe(3)

      if (!releasePrivate) {
        expect(document.querySelector('[aria-label="Edit Mine"]')).toBeNull()
        expect(lobbyHarness.queryClient.getQueryData(queryKey)).toMatchObject({ queueId: 2400 })
      }

      await releaseSnapshot()
      await releasePrivate?.()
      expect(readCalls()).toEqual([])

      expect({
        edit: document.querySelector('[aria-label="Edit Mine"]') !== null,
        session: lobbyHarness.queryClient.getQueryData(queryKey),
      }).toMatchObject({ edit: false, session: { queueId: 2400 } })

      expect(lobbyHarness.queryClient.getQueryState(queryKey)?.dataUpdateCount).toBe(version + 1)
      expect(lobbyHarness.reads.get(path)).toBe(3)
      await emit(path, createChampSelectSession({ championId: 103 }))
      expect(lobbyHarness.queryClient.getQueryData(queryKey)).toMatchObject({ queueId: 450 })
      expect(document.querySelector('[aria-label="Edit Mine"]')).not.toBeNull()
      expect(readCalls()).toEqual([])
    })
  })

  test('a late observer map cannot lift a newer private veto', async () => {
    const { path, queryKey } = gameflowSessionDescriptor

    connectRealTransport()

    const release = hold(`GET ${path} #2`)

    await openRunes()
    expect(lobbyHarness.reads.get(path)).toBe(2)
    lobbyHarness.transport.setState(path, createAramGameflow(true))
    await clickInSheet('Confirm')
    expect(lobbyHarness.reads.get(path)).toBe(3)
    expect(lobbyHarness.queryClient.getQueryData(queryKey)).toMatchObject({ map: { suppressesRunes: true } })
    await release()
    expect(lobbyHarness.queryClient.getQueryData(queryKey)).toMatchObject({ map: { suppressesRunes: true } })
    expect(readCalls()).toEqual([])
    await emit(path, createAramGameflow(false))
    expect(lobbyHarness.queryClient.getQueryData(queryKey)).toMatchObject({ map: { suppressesRunes: false } })
  })

  interface Flow {
    // Another of what's read: nothing may be written on it
    changed: object
    name: string
    open: () => Promise<void>
    path: string
    press: () => Promise<void>
    // Which of the reads as it opens is the observer's, after the screen's own: the last
    read?: number
    // Which one is the write's own: the next, unless the screen asks again after what's sent first
    readLast?: number
    // What closed as it failed
    reopen?: () => Promise<void>
    // Written before the rest is even read
    sentFirst?: string[]
    sent: string[]
  }

  const SEARCH_FLOW = {
    open: () => {
      return openLobby(SWIFT_LOBBY)
    },
    press: () => {
      return click('Find match')
    },
    sent: [`PUT ${READY}`, `POST ${SEARCH}`],
    sentFirst: [`PUT ${READY}`],
  }
  const RUNES_FLOW = {
    open: openRunes,
    press: () => {
      return clickInSheet('Confirm')
    },
    sent: RUNES_SENT,
  }

  const FLOWS: Flow[] = [
    {
      changed: { ...CUSTOM, partyId: 'B' },
      name: 'a leave, in another lobby',
      open: async () => {
        await openLobby(CUSTOM)
        await click('Leave lobby')
      },
      path: LcuPaths.lobby.lobby,
      press: () => {
        return click('Leave')
      },
      reopen: () => {
        return click('Leave lobby')
      },
      sent: [`DELETE ${LcuPaths.lobby.lobby}`],
    },
    {
      changed: { ...CUSTOM, partyId: 'B' },
      name: 'an invitation, in another lobby',
      open: async () => {
        lobbyHarness.transport.setState(LcuPaths.social.friends, [
          { availability: 'chat', gameName: 'Braum', gameTag: 'LAN', id: 'braum@pvp', puuid: 'braum', summonerId: 2 },
        ])

        lobbyHarness.transport.setState(LcuPaths.lobby.invitations, [])
        await openLobby(CUSTOM)
        await pickBraumFromInviteSheet()
      },
      path: LcuPaths.lobby.lobby,
      press: () => {
        return click('Send invites')
      },
      reopen: pickBraumFromInviteSheet,
      sent: [`POST ${LcuPaths.lobby.invitations}`],
    },
    {
      changed: { ...SWIFT_LOBBY, partyId: 'B' },
      name: "a Swift Play option's position, in another lobby",
      open: async () => {
        lobbyHarness.transport.setState(LcuPaths.lobby.lobby, SWIFT_LOBBY)
        await openScreen(QuickPlayScreen, '/connected/quick-play?option=0&part=position&slot=first')
        await pressOption('Jungle')
      },
      path: LcuPaths.lobby.lobby,
      press: () => {
        return click('Confirm')
      },
      sent: [SLOTS],
    },
    {
      ...SEARCH_FLOW,
      changed: { ...SWIFT_LOBBY, partyId: 'B' },
      name: 'a search, in another lobby',
      path: LcuPaths.lobby.lobby,
      readLast: 4,
    },
    {
      ...SEARCH_FLOW,
      changed: { ...SWIFT_LOBBY, canStartActivity: false },
      name: 'a search, in a lobby that can no longer start one',
      path: LcuPaths.lobby.lobby,
      readLast: 4,
    },
    { ...SEARCH_FLOW, changed: PENALTY, name: 'a search, after a penalty', path: LcuPaths.matchmaking.search, read: 3 },
    {
      ...RUNES_FLOW,
      changed: createChampSelectSession({ championId: 22 }),
      name: 'a rune page, for another champion',
      path: LcuPaths.champSelect.session,
    },
    {
      ...RUNES_FLOW,
      changed: createAramGameflow(true),
      name: 'a rune page, once the map hides runes',
      path: LcuPaths.gameflow.session,
    },
  ]

  describe.each(FLOWS)(
    '$name',
    ({ changed, open, path, press, read = 2, reopen = async () => {}, readLast = read + 1, sent, sentFirst = [] }) => {
      // Resolves with what lets the first read of the observer go
      async function openHeld(): Promise<() => Promise<void>> {
        connectRealTransport()

        const release = hold(`GET ${path} #${read}`)

        await open()
        expect(lobbyHarness.reads.get(path)).toBe(read)

        return release
      }

      // Nobody says whether the answer or the event is the newer one
      async function readOriginal(): Promise<Record<string, unknown>> {
        const { content } = await lobbyHarness.transport.request(path)

        lobbyHarness.reads.set(path, read)

        return isRecord(content) ? { ...content } : {}
      }

      test.each([...HOW, 'by an answer its event contradicts'])('nothing is written on it, heard of %s', async (how) => {
        const releaseFirst = await openHeld()
        const original = await readOriginal()
        const releaseLast = hold(`GET ${path} #${readLast}`)

        if (how !== 'by its event') {
          lobbyHarness.transport.setState(path, changed)
        }

        await press()
        expect(lobbyHarness.reads.get(path)).toBe(readLast)
        expect(readCalls()).toEqual(sentFirst)

        if (how !== 'when asked again') {
          await emit(path, how === 'by its event' ? changed : original)
        }

        await releaseFirst()
        await releaseLast()
        expect(readCalls()).toEqual(sentFirst)

        // The client is back to what it was, so another try goes through
        if (how === 'by an answer its event contradicts') {
          await settle(300)
          await reopen()
          await press()
          await settle(300)
          expect(readCalls()).toEqual([...sentFirst, ...sent])
        }
      })

      test.each(['while it is asked again', 'before', 'never'])(
        'goes through when nothing changed, with that read %s',
        async (when) => {
          const releaseFirst = await openHeld()
          const original = await readOriginal()

          if (when === 'before') {
            await releaseFirst()
          }

          const releaseLast = hold(`GET ${path} #${readLast}`)

          await press()
          expect(readCalls()).toEqual(sentFirst)

          if (when === 'while it is asked again') {
            await releaseFirst()
            // Something else changed, which is no matter of this
            await emit(path, { ...original, partyType: 'open' })
          }

          await releaseLast()
          expect(readCalls()).toEqual(sent)
        },
      )
    },
  )
})
