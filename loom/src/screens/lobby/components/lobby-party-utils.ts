import { communityDragonGameDataUrl } from '@/core/http/ddragon'

import type { LobbyCrest, LobbyMemberRegalia } from './lobby-screen-types'
import type { PlayerRegalia, SummonerRegalia } from '@/core/lcu/parsers/regalia'
import type { LobbyMember } from '@/features/lobby/lobby-store'
import type { MultiteamLobbyConfig } from '@/features/modes/multiteam-lobby'

// One slot per party place: the members fill the middle first, then outward, left before right; the rest invite
export function getPartySlots(members: LobbyMember[], size: number): (LobbyMember | null)[] {
  const middle = Math.floor((size - 1) / 2)
  const order = Array.from({ length: size }, (_, index) => {
    return index
  }).toSorted((left, right) => {
    return Math.abs(left - middle) - Math.abs(right - middle) || left - right
  })
  const slots: (LobbyMember | null)[] = Array.from({ length: Math.max(size, members.length) }, () => {
    return null
  })

  members.forEach((member, index) => {
    slots[order[index] ?? index] = member
  })

  return slots
}

// Arena's multiteam lobby as the client seats it: each team's places, with the member who took each one
export function getSubteamSlots(
  members: LobbyMember[],
  { playerSlotCount, subteamCount }: MultiteamLobbyConfig,
): (LobbyMember | null)[][] {
  return Array.from({ length: subteamCount }, (_team, team) => {
    return Array.from({ length: playerSlotCount }, (_place, place) => {
      return (
        members.find(({ intraSubteamPosition, subteamIndex }) => {
          return subteamIndex === team + 1 && intraSubteamPosition === place + 1
        }) ?? null
      )
    })
  })
}

// The plain banner in regalia.json, which the client hangs for players who never picked one
const DEFAULT_BANNER_ID = '1'

// League's identity customizer saves the 1-based index in PRESTIGE_LEVELS, not the unlock level.
const PRESTIGE_LEVELS = [1, 30, 50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375, 400, 425, 450, 475, 500]

function getCrest(regalia: SummonerRegalia | null | undefined): LobbyCrest | undefined {
  switch (regalia?.crestType) {
    case 'prestige': {
      const theme =
        regalia.selectedPrestigeCrest ||
        PRESTIGE_LEVELS.findLastIndex((level) => {
          return level <= (regalia.summonerLevel ?? 0)
        }) + 1

      return theme > 0 && theme <= PRESTIGE_LEVELS.length
        ? { kind: 'prestige', theme, url: `/regalia/prestige/${theme}.webp` }
        : undefined
    }
    case 'ranked': {
      const tier = regalia.highestRankedEntry?.tier

      return tier ? { kind: 'ranked', tier, url: `/regalia/ranked/${tier}.webp` } : undefined
    }
    default: {
      return undefined
    }
  }
}

// Undefined regalia is still loading: no banner yet, so the real one fades in instead of replacing the default
export function getMemberRegalia(
  regalia: PlayerRegalia | null | undefined,
  bannerSkins: Record<string, string> | null | undefined,
  summonerRegalia?: SummonerRegalia | null,
): LobbyMemberRegalia {
  const bannerId = regalia === undefined ? undefined : (regalia?.bannerId ?? DEFAULT_BANNER_ID)
  const bannerPath = bannerId ? bannerSkins?.[bannerId] : undefined

  return {
    bannerUrl: bannerPath ? communityDragonGameDataUrl(bannerPath) : undefined,
    crest: getCrest(summonerRegalia),
    tokenUrls: (regalia?.tokenIconPaths ?? []).map((iconPath) => {
      return communityDragonGameDataUrl(iconPath)
    }),
  }
}
