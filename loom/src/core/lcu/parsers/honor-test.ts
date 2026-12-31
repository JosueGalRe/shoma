import { describe, expect, test } from 'vitest'

import { DEFAULT_HONOR_SECONDS_TO_VOTE, parseHonorBallot, parseHonorConfig, parseSummonerByPuuid } from './honor'

describe('parseHonorBallot', () => {
  test('parses allies, opponents, honored players and vote count', () => {
    const ballot = parseHonorBallot({
      eligibleAllies: [
        {
          botPlayer: false,
          championId: 78,
          championName: 'Poppy',
          gameName: 'Tewtsmagewts',
          puuid: 'ally-1',
          role: 'TOP',
          skinSplashPath: '/lol-game-data/assets/v1/champion-splashes/78/78000.jpg',
          summonerId: 101,
          summonerName: 'Tewtsmagewts',
        },
        {
          championId: 202,
          championName: 'Jhin',
          puuid: 'ally-2',
          role: 'MID',
          summonerName: 'Riot Kuniso',
        },
      ],
      eligibleOpponents: [
        {
          championId: 8,
          championName: 'Vladimir',
          puuid: 'enemy-1',
          role: 'SUPPORT',
          summonerName: 'ImmaSoloBaron',
        },
      ],
      gameId: 987_654,
      honoredPlayers: [{ honorType: 'HEART', recipientPuuid: 'ally-1' }],
      votePool: { votes: 3 },
    })

    expect(ballot).toEqual({
      eligibleAllies: [
        {
          botPlayer: false,
          championId: 78,
          championName: 'Poppy',
          gameName: 'Tewtsmagewts',
          puuid: 'ally-1',
          role: 'TOP',
          skinSplashPath: '/lol-game-data/assets/v1/champion-splashes/78/78000.jpg',
          summonerId: 101,
          summonerName: 'Tewtsmagewts',
        },
        {
          botPlayer: false,
          championId: 202,
          championName: 'Jhin',
          gameName: '',
          puuid: 'ally-2',
          role: 'MIDDLE',
          skinSplashPath: '',
          summonerId: null,
          summonerName: 'Riot Kuniso',
        },
      ],
      eligibleOpponents: [
        {
          botPlayer: false,
          championId: 8,
          championName: 'Vladimir',
          gameName: '',
          puuid: 'enemy-1',
          role: 'UTILITY',
          skinSplashPath: '',
          summonerId: null,
          summonerName: 'ImmaSoloBaron',
        },
      ],
      gameId: 987_654,
      honoredPlayers: [{ honorType: 'HEART', recipientPuuid: 'ally-1' }],
      totalVotes: 3,
    })
  })

  test('returns null when there are no eligible players or payload is invalid', () => {
    expect(parseHonorBallot(null)).toBeNull()
    expect(parseHonorBallot({ eligibleAllies: [], eligibleOpponents: [] })).toBeNull()
    expect(parseHonorBallot({ eligibleAllies: [{ puuid: '   ' }] })).toBeNull()
  })

  test('clamps votePool votes to at most 4 and falls back safely when omitted', () => {
    const clamped = parseHonorBallot({
      eligibleAllies: [{ championId: 1, puuid: 'a1' }],
      votePool: { votes: 9 },
    })
    const fallback = parseHonorBallot({
      eligibleAllies: [{ championId: 1, puuid: 'a1' }],
    })

    expect(clamped?.totalVotes).toBe(4)
    expect(fallback?.totalVotes).toBe(1)
  })
})

describe('parseHonorConfig', () => {
  test('parses enabled flag and seconds to vote with defaults', () => {
    expect(parseHonorConfig({ Enabled: false, SecondsToVote: 30 })).toEqual({
      enabled: false,
      secondsToVote: 30,
    })

    expect(parseHonorConfig(null)).toEqual({
      enabled: true,
      secondsToVote: DEFAULT_HONOR_SECONDS_TO_VOTE,
    })
  })
})

describe('parseSummonerByPuuid', () => {
  test('extracts Riot ID gameName and displayName fallback', () => {
    expect(parseSummonerByPuuid({ displayName: 'Legacy', gameName: 'RiotName', tagLine: 'LAN' })).toEqual({
      gameName: 'RiotName',
      summonerName: 'Legacy',
      tagLine: 'LAN',
    })

    expect(parseSummonerByPuuid({ displayName: '', gameName: '' })).toBeNull()
  })
})
