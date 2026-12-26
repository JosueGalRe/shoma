import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { fallback, object, optional, string } from 'valibot'

import { finiteNumber, parseObjectOrNull } from '@/core/lcu/parsers/base'
import { SummonerId, type SummonerId as SummonerIdType } from '@/core/types/branded'

import type { LobbyMember, LobbyRole, LobbyRolePreferences } from '../lobby-store'
import type { CurrentSummonerPayload, LobbyViewModel } from '../view-model/lobby-view-model'

export interface LobbyActions {
  changeRole: (slot: keyof LobbyRolePreferences, role: LobbyRole) => Promise<void>
  cancelReady: () => Promise<boolean>
  deleteLobby: () => Promise<boolean>
  invitePlayer: (summonerName: string) => Promise<void>
  invitePlayersById: (summonerIds: SummonerIdType[]) => Promise<void>
  joinQueue: () => Promise<boolean>
  kickPlayer: (member: LobbyMember) => Promise<boolean>
  // Whether the client took it
  leaveQueue: () => Promise<boolean>
  promotePlayer: (member: LobbyMember) => Promise<boolean>
  // Swift Play's party ready; the leader's also finds the match
  ready: () => Promise<boolean>
  setInvitePrivilege: (member: LobbyMember, allowed: boolean) => Promise<void>
  setRolePreferences: (preferences: LobbyRolePreferences) => Promise<void>
  setPartyType: (partyType: string) => Promise<void>
}

// What the lobby will show once the client does what was asked
export interface LobbyGoal {
  isReady?: boolean
  isSearching?: boolean
}

interface AskedAction {
  // Set once it fails
  errorKey: string | null
  goal: LobbyGoal
  id: symbol
  lobbyKey: string
}

export interface LobbyActionErrors {
  ask: (goal: LobbyGoal) => symbol
  // It went through
  done: (id: symbol) => void
  errorKey: string | null
  fail: (id: symbol, errorKey: string) => void
  // For what isn't even sent
  report: (errorKey: string) => void
}

// Each action's error, until the next one, and only while it's about what's on screen: once the lobby is as it was asked
// To be, however it got there, or is another one, its answer has nothing left to say, however late it comes
export function useLobbyActionErrors(lobbyKey: string, state: Required<LobbyGoal>): LobbyActionErrors {
  const [asked, setAsked] = useState<AskedAction[]>([])
  const current = asked.filter(({ goal, ...action }) => {
    return action.lobbyKey === lobbyKey && goal.isReady !== state.isReady && goal.isSearching !== state.isSearching
  })

  if (current.length !== asked.length) {
    setAsked(current)
  }

  function add(action: Pick<AskedAction, 'errorKey' | 'goal'>): symbol {
    const id = Symbol('lobby action')

    setAsked((actions) => {
      return [
        ...actions.filter(({ errorKey }) => {
          return errorKey === null
        }),
        { ...action, id, lobbyKey },
      ]
    })

    return id
  }

  return {
    ask: (goal) => {
      return add({ errorKey: null, goal })
    },
    done: (id) => {
      setAsked((actions) => {
        return actions.filter((action) => {
          return action.id !== id
        })
      })
    },
    errorKey:
      current.findLast(({ errorKey }) => {
        return errorKey !== null
      })?.errorKey ?? null,
    fail: (id, errorKey) => {
      setAsked((actions) => {
        return actions.map((action) => {
          return action.id === id ? { ...action, errorKey } : action
        })
      })
    },
    report: (errorKey) => {
      add({ errorKey, goal: {} })
    },
  }
}

export interface UseLobbyResult {
  viewModel: LobbyViewModel
  actions: LobbyActions
  isLoading: boolean
  isLobbyLoading: boolean
  isLobbyFetching: boolean
  isConnected: boolean
  isActionPending: boolean
  isSettingPartyType: boolean
  actionError: string | null
}

const GRACE_PERIOD_DURATION_MS = 3000
const GRACE_PERIOD_TICK_MS = 250

let currentTimestamp = Date.now()
const timestampSubscribers = new Set<() => void>()
let timestampInterval: ReturnType<typeof setInterval> | null = null

function subscribeToTimestampUpdates(onStoreChange: () => void): () => void {
  timestampSubscribers.add(onStoreChange)

  if (timestampInterval === null) {
    timestampInterval = setInterval(() => {
      currentTimestamp = Date.now()

      timestampSubscribers.forEach((listener) => {
        listener()
      })
    }, GRACE_PERIOD_TICK_MS)
  }

  return () => {
    timestampSubscribers.delete(onStoreChange)

    if (timestampSubscribers.size === 0 && timestampInterval !== null) {
      clearInterval(timestampInterval)
      timestampInterval = null
    }
  }
}

function getCurrentTimestamp(): number {
  return currentTimestamp
}

export const CurrentSummonerPayloadSchema = object({
  accountId: fallback(optional(finiteNumber), undefined),
  displayName: fallback(optional(string()), undefined),
  gameName: fallback(optional(string()), undefined),
  name: fallback(optional(string()), undefined),
  profileIconId: fallback(optional(finiteNumber), undefined),
  summonerId: fallback(optional(finiteNumber), undefined),
  tagLine: fallback(optional(string()), undefined),
})

export class LobbyActionError extends Error {
  readonly errorKey: string

  constructor(errorKey: string) {
    super(errorKey)
    this.name = 'LobbyActionError'
    this.errorKey = errorKey
  }
}

export function readSummonerId(content: unknown): SummonerIdType | null {
  const summoner = parseObjectOrNull(CurrentSummonerPayloadSchema, content)
  const summonerId = summoner?.summonerId ?? summoner?.accountId

  return summonerId === undefined ? null : SummonerId(summonerId)
}

export function parseCurrentSummonerPayload(content: unknown): CurrentSummonerPayload | null {
  const summoner = parseObjectOrNull(CurrentSummonerPayloadSchema, content)

  return summoner
    ? {
        displayName: summoner.displayName,
        gameName: summoner.gameName,
        name: summoner.name,
        profileIconId: summoner.profileIconId,
        summonerId: readSummonerId(summoner) ?? undefined,
        tagLine: summoner.tagLine,
      }
    : null
}

export function useLobbyGracePeriod(isSearching: boolean): boolean {
  const now = useSyncExternalStore(subscribeToTimestampUpdates, getCurrentTimestamp, getCurrentTimestamp)
  const previousIsSearchingRef = useRef(isSearching)
  const gracePeriodEndsAtRef = useRef<number | null>(null)

  useEffect(() => {
    if (isSearching) {
      gracePeriodEndsAtRef.current = null
    } else if (previousIsSearchingRef.current) {
      gracePeriodEndsAtRef.current = Date.now() + GRACE_PERIOD_DURATION_MS
    }

    previousIsSearchingRef.current = isSearching
  }, [isSearching])

  // Derive the just-stopped edge during render (read-only) so grace activates on the
  // Transition render itself; the effect owns the bookkeeping.
  const isStartingGracePeriod = !isSearching && previousIsSearchingRef.current

  if (isSearching) {
    return false
  }

  return isStartingGracePeriod || (gracePeriodEndsAtRef.current !== null && now < gracePeriodEndsAtRef.current)
}
