import { describe, expect, it } from 'vitest'

import { parseGameflowSession } from '@/core/lcu/parsers/gameflow'

describe('parseGameflowSession', () => {
  it("reads the game's queue and map", () => {
    expect(
      parseGameflowSession({
        gameData: { gameId: 1, queue: { gameMode: 'KIWI', id: 2400, mapId: 12, type: 'KIWI' } },
        map: { gameMode: 'KIWI', id: 12, properties: { suppressRunesMasteriesPerks: true } },
        phase: 'ChampSelect',
      }),
    ).toEqual({
      gameId: 1,
      map: { id: 12, suppressesRunes: true },
      phase: 'ChampSelect',
      queue: { gameMode: 'KIWI', id: 2400, mapId: 12 },
    })
  })

  it.each([undefined, {}, { suppressRunesMasteriesPerks: false }, { suppressRunesMasteriesPerks: 'true' }])(
    'only takes the runes away when the map says so: %o',
    (properties) => {
      expect(parseGameflowSession({ map: { id: 12, properties } })?.map).toEqual({ id: 12, suppressesRunes: false })
    },
  )

  it.each([{}, { phase: null }, { phase: 3 }])('does not say a phase it does not have: %o', (session) => {
    expect(parseGameflowSession(session)?.phase).toBeNull()
  })

  it('has neither when the session does not', () => {
    expect(parseGameflowSession({ phase: 'None' })).toEqual({ gameId: null, map: null, phase: 'None', queue: null })
    expect(parseGameflowSession(null)).toBeNull()
  })
})
