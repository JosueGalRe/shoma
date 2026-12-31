import { LcuPaths } from '@shoma/protocol-contract'

import {
  DEFAULT_HONOR_SECONDS_TO_VOTE,
  type HonorBallot,
  type HonorConfig,
  parseHonorBallot,
  parseHonorConfig,
  parseSummonerByPuuid,
  type SummonerLookupName,
} from '../parsers/honor'

import { lcuQueryKey } from './descriptor-utils'

import type { LcuQueryDescriptor } from './descriptor-types'

const defaultHonorConfig: HonorConfig = {
  enabled: true,
  secondsToVote: DEFAULT_HONOR_SECONDS_TO_VOTE,
}

export const honorBallotDescriptor = {
  notFoundValue: null satisfies HonorBallot | null,
  parse: parseHonorBallot,
  path: LcuPaths.honor.ballot,
  queryKey: lcuQueryKey(LcuPaths.honor.ballot),
} satisfies LcuQueryDescriptor<HonorBallot | null>

export const honorConfigDescriptor = {
  notFoundValue: defaultHonorConfig,
  parse: parseHonorConfig,
  path: LcuPaths.honor.config,
  queryKey: lcuQueryKey(LcuPaths.honor.config),
  staleTime: 60_000,
} satisfies LcuQueryDescriptor<HonorConfig>

export function createSummonerByPuuidDescriptor(puuid: string): LcuQueryDescriptor<SummonerLookupName | null> {
  const path = LcuPaths.summoner.byPuuid(puuid)

  return {
    notFoundValue: null,
    parse: parseSummonerByPuuid,
    path,
    queryKey: lcuQueryKey(path),
    staleTime: 5 * 60_000,
  }
}
