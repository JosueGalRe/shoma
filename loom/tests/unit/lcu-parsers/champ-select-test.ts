import { describe, expect, test } from 'vitest'

import {
  parseAccountLoadout,
  parseChampSelectSession,
  parseRerollPoints,
  parseWardSkins,
} from '../../../src/core/lcu/parsers/champ-select'

describe('lcu champ-select parsers', () => {
  describe('parseChampSelectSession', () => {
    test('parses a valid session shape', () => {
      expect(
        parseChampSelectSession({
          actions: [
            [
              {
                actorCellId: 1,
                championId: 266,
                completed: false,
                id: 7,
                isAllyAction: true,
                type: 'pick',
              },
            ],
          ],
          benchChampions: [{ championId: 22, isPriority: false }, { championId: 103 }],
          benchEnabled: true,
          gameMode: 'ARAM',
          localPlayerCellId: 1,
          myTeam: [{ cellId: 1, championId: 266, displayName: 'Player One' }],
          theirTeam: [{ cellId: 6, championId: 103 }],
          timer: { adjustedTimeLeftInPhase: 30_000, phase: 'PLANNING' },
        }),
      ).toEqual({
        actions: [
          [
            {
              actorCellId: 1,
              championId: 266,
              completed: false,
              id: 7,
              isAllyAction: true,
              isInProgress: undefined,
              type: 'pick',
            },
          ],
        ],
        benchChampions: [{ championId: 22, isPriority: false }, { championId: 103, isPriority: undefined }],
        benchEnabled: true,
        gameMode: 'ARAM',
        localPlayerCellId: 1,
        mapId: undefined,
        myTeam: [
          {
            assignedPosition: undefined,
            cellId: 1,
            championId: 266,
            championPickIntent: undefined,
            displayName: 'Player One',
            selectedSkinId: undefined,
            spell1Id: undefined,
            spell2Id: undefined,
            summonerId: undefined,
            team: undefined,
          },
        ],
        queueId: undefined,
        theirTeam: [
          {
            assignedPosition: undefined,
            cellId: 6,
            championId: 103,
            championPickIntent: undefined,
            displayName: undefined,
            selectedSkinId: undefined,
            spell1Id: undefined,
            spell2Id: undefined,
            summonerId: undefined,
            team: undefined,
          },
        ],
        timer: {
          adjustedTimeLeftInPhase: 30_000,
          internalNowInEpochMs: undefined,
          isInfinite: undefined,
          phase: 'PLANNING',
          totalTimeInPhase: undefined,
        },
      })
    })

    test('returns null when required fields are missing or malformed', () => {
      expect(parseChampSelectSession({ actions: [], myTeam: [], theirTeam: [] })).toBeNull()
      expect(parseChampSelectSession({ actions: {}, myTeam: [], theirTeam: [], timer: {} })).toBeNull()
      expect(parseChampSelectSession({ actions: [], myTeam: {}, theirTeam: [], timer: {} })).toBeNull()
      expect(parseChampSelectSession({ actions: [], myTeam: [], theirTeam: {}, timer: {} })).toBeNull()
    })
  })

  describe('parseRerollPoints', () => {
    test('parses finite reroll point fields', () => {
      expect(
        parseRerollPoints({
          currentPoints: 125,
          maxRolls: 2,
          numberOfRolls: 1,
          pointsCostToRoll: 250,
          pointsToReroll: 125,
        }),
      ).toEqual({
        currentPoints: 125,
        maxRolls: 2,
        numberOfRolls: 1,
        pointsCostToRoll: 250,
        pointsToReroll: 125,
      })
    })

    test('sets wrong or missing fields to undefined', () => {
      expect(
        parseRerollPoints({
          currentPoints: '125',
          maxRolls: Number.NaN,
          numberOfRolls: null,
          pointsCostToRoll: Number.POSITIVE_INFINITY,
        }),
      ).toEqual({
        currentPoints: undefined,
        maxRolls: undefined,
        numberOfRolls: undefined,
        pointsCostToRoll: undefined,
        pointsToReroll: undefined,
      })
    })

    test('returns null for non-object content', () => {
      expect(parseRerollPoints(null)).toBeNull()
      expect(parseRerollPoints(undefined)).toBeNull()
      expect(parseRerollPoints('bad')).toBeNull()
      expect(parseRerollPoints([])).toBeNull()
    })
  })

  describe('parseWardSkins', () => {
    test('keeps the owned ward skins and the default one', () => {
      expect(
        parseWardSkins([
          { id: 0, name: 'Default', ownership: { owned: false } },
          { id: 1, name: 'Owned', ownership: { owned: true } },
          { id: 2, name: 'Not owned', ownership: { owned: false } },
        ]).map(({ id }) => {
          return id
        }),
      ).toEqual([0, 1])
    })
  })

  describe('parseAccountLoadout', () => {
    test('reads the ward skin slot of the first loadout', () => {
      expect(parseAccountLoadout([{ id: 'a', loadout: { WARD_SKIN_SLOT: { itemId: 249 } } }])).toEqual({
        emotes: null,
        id: 'a',
        wardSkinId: 249,
      })
      expect(parseAccountLoadout([{ id: 'a', loadout: {} }])).toEqual({ emotes: null, id: 'a', wardSkinId: null })
      expect(parseAccountLoadout([])).toBeNull()
    })
  })
})
