import { describe, expect, test } from 'vitest'

import { parseBannerSkins, parsePlayerRegalia, parseSummonerRegalia } from '../../../src/core/lcu/parsers/regalia'

const tokenPath = (id: number, level: string) => {
  return `/lol-game-data/assets/ASSETS/Challenges/Config/${id}/Tokens/${level}.png`
}

describe('regalia parsers', () => {
  test('reads the equipped prestige theme independently of the player level', () => {
    const data = { crestType: 'prestige', selectedPrestigeCrest: 4, summonerLevel: 520 }

    expect(parseSummonerRegalia({ ...data, profileIconId: 123 })).toEqual(data)
  })

  test.each(['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'])('normalizes %s for the ranked asset', (tier) => {
    expect(parseSummonerRegalia({ crestType: 'ranked', highestRankedEntry: { tier } })).toEqual({
      crestType: 'ranked',
      highestRankedEntry: { tier: tier.toLowerCase() },
    })
  })

  test('ignores unknown ranks without losing a prestige crest', () => {
    expect(parseSummonerRegalia({ crestType: 'prestige', summonerLevel: 30, highestRankedEntry: { tier: 'NONE' } })).toEqual({ crestType: 'prestige', summonerLevel: 30 })
  })

  test.each([null, {}, { crestType: 'invalid' }, { crestType: 'prestige', selectedPrestigeCrest: 1.5 }, { crestType: 'prestige', summonerLevel: -1 }])('rejects invalid regalia %j', (data) => {
    expect(parseSummonerRegalia(data)).toBeNull()
  })

  test('reads the banner and the icon of each shown token at its current level', () => {
    expect(
      parsePlayerRegalia({
        bannerId: '10',
        crestId: '1',
        prestigeCrestBorderLevel: 475,
        topChallenges: [
          { currentLevel: 'GRANDMASTER', id: 204102, levelToIconPath: { GRANDMASTER: tokenPath(204102, 'GRANDMASTER') } },
          { currentLevel: 'NONE', id: 1, levelToIconPath: { GOLD: tokenPath(1, 'GOLD') } },
          { id: 2 },
        ],
      }),
    ).toEqual({ bannerId: '10', tokenIconPaths: [tokenPath(204102, 'GRANDMASTER')] })
  })

  test('treats the empty banner of a player who never set one as unset', () => {
    expect(parsePlayerRegalia({ bannerId: '', crestId: '', prestigeCrestBorderLevel: 0, topChallenges: [] })).toEqual({
      bannerId: null,
      tokenIconPaths: [],
    })
    expect(parsePlayerRegalia(null)).toBeNull()
  })

  test('maps only the banners of the game data catalog by id', () => {
    expect(
      parseBannerSkins([
        { assetPath: '/lol-game-data/assets/ASSETS/Regalia/BannerSkins/default.png', id: '1', regaliaType: 'kBanner' },
        { assetPath: '/lol-game-data/assets/', id: '', regaliaType: 'kNone' },
        { id: '3' },
      ]),
    ).toEqual({ '1': '/lol-game-data/assets/ASSETS/Regalia/BannerSkins/default.png' })
    expect(parseBannerSkins('bad')).toEqual({})
  })
})
