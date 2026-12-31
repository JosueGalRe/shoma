import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { resolveChampionLoading } from '@/lib/asset-resolver'

import type { ChampionSummary } from '@/core/http/ddragon'
import type { HonorCandidate, SummonerLookupName } from '@/core/lcu/parsers/honor'

export type HonorTeamKind = 'ally' | 'opponent'

// Matches Riot's `HONOR_DISABLED_GAME_MODES` in `rcp-fe-lol-postgame`.
const HONOR_DISABLED_GAME_MODES: ReadonlySet<string> = new Set([
  'CHERRY',
  'CUSTOM',
  'PRACTICETOOL',
  'PROMETHIUM',
  'STRAWBERRY',
  'TFT',
  'TUTORIAL',
])

export function isHonorEnabledForMode(enabled: boolean, gameMode: string | undefined): boolean {
  if (!enabled) {
    return false
  }

  if (!gameMode) {
    return true
  }

  return !HONOR_DISABLED_GAME_MODES.has(gameMode.trim().toUpperCase())
}

export function resolveCandidateChampionName(
  candidate: HonorCandidate,
  champions: readonly ChampionSummary[] | undefined,
): string {
  if (candidate.championName) {
    return candidate.championName
  }

  const champion = champions?.find((entry) => {
    return entry.id === candidate.championId
  })

  return champion?.name ?? ''
}

export function resolveCandidateDisplayName(
  candidate: HonorCandidate,
  lookup: SummonerLookupName | null | undefined,
  champions: readonly ChampionSummary[] | undefined,
): string {
  if (candidate.gameName) {
    return candidate.gameName
  }

  if (candidate.summonerName) {
    return candidate.summonerName
  }

  if (lookup?.gameName) {
    return lookup.gameName
  }

  if (lookup?.summonerName) {
    return lookup.summonerName
  }

  return resolveCandidateChampionName(candidate, champions)
}

export function resolveCandidateArt(
  candidate: HonorCandidate,
  champions: readonly ChampionSummary[] | undefined,
): string | undefined {
  if (candidate.skinSplashPath) {
    return communityDragonGameDataUrl(candidate.skinSplashPath)
  }

  const loading = champions ? resolveChampionLoading(candidate.championId, [...champions]) : undefined

  if (loading) {
    return loading
  }

  if (candidate.championId > 0) {
    return communityDragonGameDataUrl(`/lol-game-data/assets/v1/champion-icons/${candidate.championId}.png`)
  }

  return undefined
}

export function buildVotePips(totalVotes: number, honoredCount: number): boolean[] {
  const safeTotal = Math.max(0, totalVotes)
  const remaining = Math.max(0, safeTotal - Math.max(0, honoredCount))

  return Array.from({ length: safeTotal }, (_unused, index) => {
    return index < remaining
  })
}

export function prefersReducedMotion(): boolean {
  if (typeof globalThis.matchMedia !== 'function') {
    return false
  }

  return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
}
