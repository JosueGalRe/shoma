import { describe, expect, it } from 'vitest'

import { SummonerId } from '@/core/types/branded'

import { getMemberRegalia, getPartySlots, getSubteamSlots } from './lobby-party-utils'

import type { LobbyMember } from '@/features/lobby/lobby-store'

function member(id: number): LobbyMember {
  return {
    allowedInviteOthers: false,
    displayName: `Player ${id}`,
    firstPositionPreference: 'UNSELECTED',
    iconUrl: null,
    isLeader: false,
    isLocalMember: id === 1,
    profileIconId: null,
    puuid: null,
    secondPositionPreference: 'UNSELECTED',
    summonerId: SummonerId(id),
  }
}

function ids(slots: (LobbyMember | null)[]) {
  return slots.map((slot) => {
    return slot ? Number(slot.summonerId) : null
  })
}

describe('getSubteamSlots', () => {
  it('puts each member in their team and place, leaving the unseated out', () => {
    const slots = getSubteamSlots(
      [
        { ...member(1), intraSubteamPosition: 2, subteamIndex: 1 },
        { ...member(2), intraSubteamPosition: 1, subteamIndex: 3 },
        { ...member(3), intraSubteamPosition: 0, subteamIndex: 0 },
      ],
      { playerSlotCount: 2, subteamCount: 3 },
    )

    expect(
      slots.map((team) => {
        return ids(team)
      }),
    ).toEqual([
      [null, 1],
      [null, null],
      [2, null],
    ])
  })
})

describe('getPartySlots', () => {
  it('puts the first member in the middle and fills outward, left first', () => {
    expect(ids(getPartySlots([member(1)], 5))).toEqual([null, null, 1, null, null])
    expect(ids(getPartySlots([member(1), member(2), member(3)], 5))).toEqual([null, 2, 1, 3, null])
    expect(ids(getPartySlots([1, 2, 3, 4, 5].map(member), 5))).toEqual([4, 2, 1, 3, 5])
  })

  it('leaves a duo its second place on the right', () => {
    expect(ids(getPartySlots([member(1)], 2))).toEqual([1, null])
  })

  it('keeps members past the party size instead of dropping them', () => {
    expect(ids(getPartySlots([member(1), member(2)], 1))).toEqual([1, 2])
  })
})

describe('getMemberRegalia', () => {
  it.each([1, 7, 21])('uses equipped prestige theme %i even before the challenges summary arrives', (theme) => {
    const { crest } = getMemberRegalia(undefined, undefined, {
      crestType: 'prestige',
      selectedPrestigeCrest: theme,
      summonerLevel: 250,
    })

    expect(crest).toEqual({ kind: 'prestige', theme, url: `/regalia/prestige/${theme}.webp` })
  })

  it.each([
    [1, 1],
    [29, 1],
    [30, 2],
    [49, 2],
    [50, 3],
    [74, 3],
    [75, 4],
    [99, 4],
    [100, 5],
    [475, 20],
    [499, 20],
    [500, 21],
    [2000, 21],
  ])('falls back at level %i to prestige theme %i', (summonerLevel, theme) => {
    const { crest } = getMemberRegalia(null, null, { crestType: 'prestige', selectedPrestigeCrest: 0, summonerLevel })

    expect(crest).toMatchObject({ kind: 'prestige', theme })
  })

  it('uses the level when the selected crest is absent', () => {
    expect(getMemberRegalia(null, null, { crestType: 'prestige', summonerLevel: 125 }).crest).toMatchObject({ theme: 6 })
  })

  it('uses the highest ranked tier when ranked is equipped', () => {
    const { crest } = getMemberRegalia(null, null, {
      crestType: 'ranked',
      highestRankedEntry: { tier: 'challenger' },
      selectedPrestigeCrest: 2,
    })

    expect(crest).toEqual({ kind: 'ranked', tier: 'challenger', url: '/regalia/ranked/challenger.webp' })
  })

  it.each([
    null,
    { crestType: 'none', selectedPrestigeCrest: 2 },
    { crestType: 'ranked', summonerLevel: 90 },
    { crestType: 'prestige', summonerLevel: 0 },
    { crestType: 'prestige', selectedPrestigeCrest: 22 },
  ] as const)('leaves the avatar bare for %j', (regalia) => {
    expect(getMemberRegalia(null, null, regalia).crest).toBeUndefined()
  })

  const bannerSkins = {
    '1': '/lol-game-data/assets/ASSETS/Regalia/BannerSkins/default.png',
    '10': '/lol-game-data/assets/ASSETS/Regalia/BannerSkins/HallofLegends2024SignatureBanner.png',
  }

  it('resolves the banner and the tokens', () => {
    const regalia = getMemberRegalia(
      {
        bannerId: '10',
        tokenIconPaths: ['/lol-game-data/assets/ASSETS/Challenges/Config/204102/Tokens/GRANDMASTER.png'],
      },
      bannerSkins,
    )

    expect(regalia.bannerUrl).toMatch(/\/assets\/regalia\/bannerskins\/halloflegends2024signaturebanner\.png$/u)
    expect(regalia.tokenUrls).toEqual([expect.stringMatching(/\/challenges\/config\/204102\/tokens\/grandmaster\.png$/u)])
  })

  it('hangs the default banner for a player who never picked one, none while loading', () => {
    expect(getMemberRegalia({ bannerId: null, tokenIconPaths: [] }, bannerSkins).bannerUrl).toMatch(
      /\/bannerskins\/default\.png$/u,
    )

    expect(getMemberRegalia(null, bannerSkins).bannerUrl).toMatch(/\/bannerskins\/default\.png$/u)

    expect(getMemberRegalia(undefined, bannerSkins)).toEqual({ bannerUrl: undefined, tokenUrls: [] })
  })

  it('leaves out a banner the catalog lacks', () => {
    expect(getMemberRegalia({ bannerId: '99', tokenIconPaths: [] }, bannerSkins).bannerUrl).toBeUndefined()
  })
})
