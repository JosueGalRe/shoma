import { describe, expect, test } from 'vitest'

import {
  emptyLobbyQueueStatus,
  parseLobbyInvites,
  parseLobbyMembers,
  parseLobbyMode,
  parseQueueStatus,
  parseScarcePositions,
  readDisplayName,
  readKickedNotificationId,
  readQuickPlayKeystone,
  readRole,
} from '../../../src/core/lcu/parsers/lobby'

describe('lcu lobby parsers', () => {
  test('reads a kick only from the newest lobby notification, as the client does', () => {
    const kicked = { notificationId: 'n2', notificationReason: 'KICKED', summonerIds: [1], timestamp: 2 }
    const timeout = { notificationId: 'n1', notificationReason: 'Timeout', summonerIds: [1], timestamp: 1 }

    expect(readKickedNotificationId([timeout, kicked])).toBe('n2')
    expect(readKickedNotificationId([kicked, timeout])).toBeNull()
    expect(readKickedNotificationId([])).toBeNull()
    expect(readKickedNotificationId(null)).toBeNull()
  })

  describe('Swift Play', () => {
    test('reads each member\'s two options and party ready', () => {
      const slot = { championId: 222, perks: '{"perkStyle":8000}', positionPreference: 'BOTTOM', skinId: 222002, spell1: 4, spell2: 7 }
      const { members } = parseLobbyMembers(
        {
          localMember: { summonerId: 1 },
          members: [
            { memberData: { isPlayerReady: 'true' }, playerSlots: [slot, { championId: 1 }], summonerId: 1 },
            { memberData: { 'TFT.Tactician': 'x' }, summonerId: 2 },
          ],
        },
        {},
        null,
      )

      expect(members[0]).toMatchObject({
        isQuickPlayReady: true,
        quickPlaySlots: [slot, { championId: 1, perks: '', positionPreference: 'UNSELECTED', skinId: 0, spell1: 0, spell2: 0 }],
      })
      expect(members[1]).toMatchObject({ isQuickPlayReady: false, quickPlaySlots: [] })
    })

    test('reads an option\'s keystone from its perks JSON', () => {
      expect(readQuickPlayKeystone('{"perkIds":[8008,8009,9103],"perkStyle":8000,"perkSubStyle":8200}')).toBe(8008)
      expect(readQuickPlayKeystone('')).toBeNull()
      expect(readQuickPlayKeystone('{"perkIds":[]}')).toBeNull()
      expect(readQuickPlayKeystone('not json')).toBeNull()
    })

    test('reads the scarce positions', () => {
      expect(parseScarcePositions({ scarcePositions: ['JUNGLE', 'UTILITY', 'NOPE'] })).toEqual(['JUNGLE', 'UTILITY'])
      expect(parseScarcePositions({})).toEqual([])
    })
  })

  describe('parseLobbyMembers', () => {
    test('parses members with icon urls, current summoner enrichment, defaults, and sorting', () => {
      const result = parseLobbyMembers(
        {
          localMember: { summonerId: 2 },
          members: [
            {
              allowedInviteOthers: true,
              displayName: 'Charlie',
              firstPositionPreference: 'BOTTOM',
              isLeader: false,
              profileIconId: 33,
              secondPositionPreference: 'UTILITY',
              summonerId: 3,
            },
            {
              allowedInviteOthers: 'yes',
              firstPositionPreference: 'INVALID',
              isLeader: false,
              puuid: 'local-puuid',
              secondPositionPreference: 'TOP',
              summonerIconId: 22,
              summonerId: 2,
            },
            {
              displayName: 'Alpha',
              firstPositionPreference: 'JUNGLE',
              isLeader: true,
              secondPositionPreference: 'MIDDLE',
              summonerId: 4,
            },
            {
              displayName: 'Bravo',
              isLeader: false,
              summonerId: 5,
            },
            null,
            { displayName: 'No id' },
          ],
        },
        {
          2: '/icons/2.png',
          4: null,
          5: '/icons/5.png',
        },
        { gameName: 'LocalHero', tagLine: 'NA1' },
      )

      expect(result.localSummonerId).toBe(2)
      expect(result.members.map((member) => {return member.summonerId})).toEqual([2, 4, 5, 3])

expect(result.members[0]).toEqual({
allowedInviteOthers: false,
        displayName: 'LocalHero#NA1',
        fifthPositionPreference: 'UNSELECTED',
        firstPositionPreference: 'UNSELECTED',
        fourthPositionPreference: 'UNSELECTED',
iconUrl: '/icons/2.png',
isLeader: false,
isLocalMember: true,
isQuickPlayReady: false,
profileIconId: 22,
puuid: 'local-puuid',
quickPlaySlots: [],
secondPositionPreference: 'TOP',
        summonerId: 2,
        thirdPositionPreference: 'UNSELECTED',
})

      expect(result.members[1]?.displayName).toBe('Alpha')
      expect(result.members[1]?.isLeader).toBe(true)
      expect(result.members[1]?.iconUrl).toBeNull()
      expect(result.members[2]?.displayName).toBe('Bravo')
      expect(result.members[2]?.iconUrl).toBe('/icons/5.png')
      expect(result.members[3]?.displayName).toBe('Charlie')
    })

    test('returns empty members for missing or malformed content', () => {
      expect(parseLobbyMembers(null, {}, null)).toEqual({ localSummonerId: null, members: [], partyId: null })
      expect(parseLobbyMembers({ members: 'not-array' }, {}, null)).toEqual({ localSummonerId: null, members: [], partyId: null })
    })

    test('honors explicit local member flag when localMember is missing', () => {
      const result = parseLobbyMembers({ members: [{ displayName: 'Flagged', isLocalMember: true, summonerId: 9 }] }, {}, null)

      expect(result.localSummonerId).toBeNull()
    })

    test('reads the five-slot position preferences from the top-level v2 lobby fields', () => {
      const result = parseLobbyMembers(
        {
          members: [
            {
              displayName: 'JadePlayer',
              fifthPositionPreference: 'UTILITY',
              firstPositionPreference: 'JUNGLE',
              fourthPositionPreference: 'BOTTOM',
              secondPositionPreference: 'MIDDLE',
              summonerId: 7,
              thirdPositionPreference: 'TOP',
            },
          ],
        },
        {},
        null,
      )

      expect(result.members[0]).toEqual(
        expect.objectContaining({
          fifthPositionPreference: 'UTILITY',
          firstPositionPreference: 'JUNGLE',
          fourthPositionPreference: 'BOTTOM',
          secondPositionPreference: 'MIDDLE',
          thirdPositionPreference: 'TOP',
        }),
      )
    })
  })

  describe('parseQueueStatus', () => {
    test('returns empty status for 404, null, undefined, and malformed payloads', () => {
      expect(parseQueueStatus({ queueId: 420, searchState: 'Searching' }, 404)).toEqual(emptyLobbyQueueStatus)
      expect(parseQueueStatus(null, 200)).toEqual(emptyLobbyQueueStatus)
      expect(parseQueueStatus(undefined, 200)).toEqual(emptyLobbyQueueStatus)
      expect(parseQueueStatus('bad', 200)).toEqual(emptyLobbyQueueStatus)
    })

    test('reads search state and queue id from direct and nested fields', () => {
      expect(parseQueueStatus({ queueId: 420, searchState: 'Searching' }, 200)).toEqual({
        isSearching: true,
        queueId: 420,
        searchState: 'Searching',
      })

      expect(parseQueueStatus({ lobby: { queueId: 440 }, state: 'Found' }, null)).toEqual({
        isSearching: true,
        queueId: 440,
        searchState: 'Found',
      })
    })

    test('treats invalid and error states as not searching', () => {
      expect(parseQueueStatus({ queueId: 420, searchState: 'Invalid' }, 200)).toEqual({
        isSearching: false,
        queueId: 420,
        searchState: 'Invalid',
      })

      expect(parseQueueStatus({ queueId: 420, state: 'Error' }, 200)).toEqual({
        isSearching: false,
        queueId: 420,
        searchState: 'Error',
      })
    })

    test('treats canceled and terminal service states as not searching', () => {
      for (const searchState of ['Canceled', 'AbandonedLowPriorityQueue', 'ServiceError', 'ServiceShutdown']) {
        expect(parseQueueStatus({ queueId: 420, searchState }, 200).isSearching).toBe(false)
      }
    })
  })

  describe('parseLobbyMode', () => {
    test('prefers known queue ids over game mode strings', () => {
      expect(parseLobbyMode({ gameConfig: { gameMode: 'ARAM', queueId: 420 } })).toBe('ranked-solo-duo')
    })

    test('reads game modes and falls back to map id or normal draft', () => {
      expect(parseLobbyMode({ gameConfig: { gameMode: 'RANKED_FLEX_SR' } })).toBe('ranked-flex')
      expect(parseLobbyMode({ gameConfig: { gameMode: 'CHERRY' } })).toBe('arena')
      expect(parseLobbyMode({ gameConfig: { gameMode: 'CUSTOM_GAME' } })).toBe('custom')
      expect(parseLobbyMode({ gameConfig: { mapId: 12 } })).toBe('aram')
      expect(parseLobbyMode(null)).toBe('normal-draft')
    })
  })

  describe('parseLobbyInvites', () => {
    test('parses valid invites and filters invalid entries', () => {
      expect(
        parseLobbyInvites([
          { fromSummonerId: 11, fromSummonerName: 'Primary', invitationId: 'invite-1', state: 'Pending' },
          { fromSummonerDisplayName: 'Fallback', id: 'invite-2' },
          { fromSummonerName: 'Missing id' },
          null,
        ]),
      ).toEqual([
        { fromSummonerId: 11, fromSummonerName: 'Primary', id: 'invite-1', state: 'Pending' },
        { fromSummonerId: null, fromSummonerName: 'Fallback', id: 'invite-2', state: null },
      ])
    })

    test('returns empty array for non-array content', () => {
      expect(parseLobbyInvites(null)).toEqual([])
      expect(parseLobbyInvites({ invitationId: 'one' })).toEqual([])
    })
  })

  describe('readRole', () => {
    test('returns known roles and defaults unknown values to unselected', () => {
      expect(readRole('TOP')).toBe('TOP')
      expect(readRole('FILL')).toBe('FILL')
      expect(readRole('')).toBe('UNSELECTED')
      expect(readRole('MID')).toBe('UNSELECTED')
      expect(readRole(null)).toBe('UNSELECTED')
    })
  })

  describe('readDisplayName', () => {
    test('uses supported display name fields and appends tag lines only when needed', () => {
      expect(readDisplayName({ displayName: 'Display', tagLine: 'EUW' })).toBe('Display#EUW')
      expect(readDisplayName({ gameName: 'Game', tagLine: 'NA1' })).toBe('Game#NA1')
      expect(readDisplayName({ name: 'Name#KR1', tagLine: 'KR1' })).toBe('Name#KR1')
      expect(readDisplayName({ summonerName: 'Summoner' })).toBe('Summoner')
      expect(readDisplayName({ displayName: '' })).toBe('Unknown summoner')
      expect(readDisplayName({ displayName: '', summonerName: 'Summoner' })).toBe('Summoner')
      expect(readDisplayName({})).toBe('Unknown summoner')
    })
  })
})
