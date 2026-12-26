import { describe, expect, test } from 'vitest'

import { lobbySessionDescriptor, perksCurrentPageDescriptor, summonerSpellsDescriptor } from '../../src/core/lcu/queries'

describe('lcu query parsers', () => {
  test('uses an empty lobby fallback for missing lobby sessions', () => {
    expect(lobbySessionDescriptor.notFoundValue).toMatchObject({
      localSummonerId: null,
      members: [],
      queueId: null,
    })
  })

  // A preset's too, 50 to 59
  test.each([-2_147_483_648, -1, 0, 7, 50, 59, 2_147_483_647])('reads the rune page in use with the int32 id %d', (id) => {
    expect(perksCurrentPageDescriptor.parse({ id, name: 'Page' })).toEqual({ id })
  })

  test.each([null, '', [], {}, { id: null }, { id: '7' }, { id: 7.5 }, { id: 2_147_483_648 }, { id: -2_147_483_649 }])(
    'does not take %j for the rune page in use',
    (content) => {
      expect(perksCurrentPageDescriptor.parse(content)).toBeNull()
    },
  )

  test('filters invalid summoner spells and empty game modes', () => {
    const result = summonerSpellsDescriptor.parse([
      {
        description: 'Valid spell.',
        gameModes: ['CLASSIC', '', 123, 'ARAM'],
        iconPath: '/spell.png',
        id: 4,
        name: 'Flash',
      },
      {
        id: 14,
        name: '',
      },
    ])

    expect(result).toHaveLength(1)

    expect(result?.[0]).toMatchObject({
      description: 'Valid spell.',
      gameModes: ['CLASSIC', 'ARAM'],
      iconPath: '/spell.png',
      id: 4,
      name: 'Flash',
    })
  })
})
