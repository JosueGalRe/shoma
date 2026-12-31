import { describe, expect, test } from 'vitest'

import { parseInvites } from '../../../src/core/lcu/parsers/invites'

describe('lcu invites parser', () => {
  test('parses invites with direct and fallback id, mode, and inviter fields', () => {
    expect(
      parseInvites([
        { gameMode: 'RANKED', id: 'one', inviterName: 'Primary' },
        { fromSummonerName: 'Summoner', gameConfig: { gameMode: 'ARAM' }, invitationId: 'two' },
        { fromDisplayName: 'Display', gameConfig: { queueId: 420 }, inviteId: 'three' },
        { fromName: 'FromName', gameConfig: { mapId: 12 }, id: 'four' },
        { id: 'five', mapId: 11 },
      ]),
    ).toEqual([
      { gameMode: 'RANKED', id: 'one', inviterName: 'Primary', mapId: null, queueId: null },
      { gameMode: 'ARAM', id: 'two', inviterName: 'Summoner', mapId: null, queueId: null },
      { gameMode: null, id: 'three', inviterName: 'Display', mapId: null, queueId: 420 },
      { gameMode: null, id: 'four', inviterName: 'FromName', mapId: 12, queueId: null },
      { gameMode: null, id: 'five', inviterName: null, mapId: 11, queueId: null },
    ])
  })

  test('trims strings and skips entries without usable ids', () => {
    expect(
      parseInvites([
        { gameMode: '  SWIFTPLAY  ', id: '  kept  ', inviterName: '  Friend  ' },
        { gameMode: 'ARAM', id: '' },
        { invitationId: '   ', inviterName: 'Nobody' },
        null,
      ]),
    ).toEqual([{ gameMode: 'SWIFTPLAY', id: 'kept', inviterName: 'Friend', mapId: null, queueId: null }])
  })

  test('leaves missing labels for the UI to localize', () => {
    expect(parseInvites([{ id: 'sparse' }])).toEqual([
      { gameMode: null, id: 'sparse', inviterName: null, mapId: null, queueId: null },
    ])
  })

  test('returns empty array for non-array content and empty arrays', () => {
    expect(parseInvites(null)).toEqual([])
    expect(parseInvites(undefined)).toEqual([])
    expect(parseInvites({ id: 'one' })).toEqual([])
    expect(parseInvites([])).toEqual([])
  })
})
