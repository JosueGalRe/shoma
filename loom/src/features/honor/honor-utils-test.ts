import { describe, expect, test } from 'vitest'

import { ChampionId } from '@/core/types/branded'

import { buildVotePips, resolveCandidateArt, resolveCandidateDisplayName } from './honor-utils'

import type { ChampionSummary } from '@/core/http/ddragon'
import type { HonorCandidate } from '@/core/lcu/parsers/honor'

function makeChampion(id: number, key: string, name: string): ChampionSummary {
  return {
    id: ChampionId(id),
    image: { full: `${key}.png`, group: 'champion', h: 48, sprite: 'champion0.png', w: 48, x: 0, y: 0 },
    key,
    name,
    partype: 'Mana',
    stats: {},
    tags: [],
    title: name,
  }
}

const CHAMPIONS: ChampionSummary[] = [makeChampion(78, 'Poppy', 'Poppy'), makeChampion(202, 'Jhin', 'Jhin')]

function makeCandidate(overrides: Partial<HonorCandidate> = {}): HonorCandidate {
  return {
    botPlayer: false,
    championId: 78,
    championName: 'Poppy',
    gameName: '',
    puuid: 'puuid-1',
    role: 'TOP',
    skinSplashPath: '',
    summonerId: 1,
    summonerName: '',
    ...overrides,
  }
}

describe('honor-utils', () => {
  test('prefers skinSplashPath via CDragon, then champion loading portrait', () => {
    expect(
      resolveCandidateArt(
        makeCandidate({ skinSplashPath: '/lol-game-data/assets/v1/champion-splashes/78/78001.jpg' }),
        CHAMPIONS,
      ),
    ).toBe('https://api.shoma.lol/cdragon/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-splashes/78/78001.jpg')

    expect(resolveCandidateArt(makeCandidate({ championId: 202 }), CHAMPIONS)).toBe(
      'https://ddragon.leagueoflegends.com/cdn/img/champion/loading/Jhin_0.jpg',
    )
  })

  test('resolves display name from gameName, summonerName, lookup, then champion name', () => {
    expect(resolveCandidateDisplayName(makeCandidate({ gameName: 'RiotID', summonerName: 'Old' }), null, CHAMPIONS)).toBe(
      'RiotID',
    )

    expect(resolveCandidateDisplayName(makeCandidate({ summonerName: 'Legacy' }), null, CHAMPIONS)).toBe('Legacy')

    expect(
      resolveCandidateDisplayName(makeCandidate(), { gameName: 'LookupName', summonerName: '', tagLine: 'NA1' }, CHAMPIONS),
    ).toBe('LookupName')

    expect(resolveCandidateDisplayName(makeCandidate({ championName: '' }), null, CHAMPIONS)).toBe('Poppy')
  })

  test('builds diamond vote pips reflecting remaining votes', () => {
    expect(buildVotePips(3, 0)).toEqual([true, true, true])
    expect(buildVotePips(3, 1)).toEqual([true, true, false])
    expect(buildVotePips(3, 3)).toEqual([false, false, false])
  })
})
