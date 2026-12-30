import { type Accessor, createEffect, createMemo, createSignal } from 'solid-js'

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

// Solid Query 6 suspends or throws when reading `.data` before a query settles; read it only once settled
export function readQueryData<T>(query: { data: T | undefined; isRefetchError: boolean; isSuccess: boolean }): T | undefined {
  return query.isSuccess || query.isRefetchError ? query.data : undefined
}

// Each action's error, until the next one, and only while it's about what's on screen: once the lobby is as it was asked
// To be, however it got there, or is another one, its answer has nothing left to say, however late it comes
export function useLobbyActionErrors(lobbyKey: Accessor<string>, state: Accessor<Required<LobbyGoal>>): LobbyActionErrors {
  const [asked, setAsked] = createSignal<AskedAction[]>([])

  const current = createMemo(() => {
    const key = lobbyKey()
    const currentState = state()

    return asked().filter(({ goal, ...action }) => {
      return action.lobbyKey === key && goal.isReady !== currentState.isReady && goal.isSearching !== currentState.isSearching
    })
  })

  createEffect(
    () => {
      return { currentActions: current(), total: asked().length }
    },
    ({ currentActions, total }) => {
      if (currentActions.length !== total) {
        setAsked(currentActions)
      }
    },
  )

  function add(action: Pick<AskedAction, 'errorKey' | 'goal'>): symbol {
    const id = Symbol('lobby action')
    const key = lobbyKey()

    setAsked((actions) => {
      return [
        ...actions.filter(({ errorKey }) => {
          return errorKey === null
        }),
        { ...action, id, lobbyKey: key },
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
    get errorKey() {
      return (
        current().findLast(({ errorKey }) => {
          return errorKey !== null
        })?.errorKey ?? null
      )
    },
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

export function useLobbyGracePeriod(isSearching: Accessor<boolean> | boolean): Accessor<boolean> {
  const readIsSearching = () => {
    return typeof isSearching === 'function' ? isSearching() : isSearching
  }

  const [now, setNow] = createSignal(Date.now())
  let previousIsSearching = false
  let gracePeriodEndsAt: number | null = null

  const graceEndsAt = createMemo(() => {
    const searching = readIsSearching()

    if (searching) {
      gracePeriodEndsAt = null
    } else if (previousIsSearching) {
      gracePeriodEndsAt = Date.now() + GRACE_PERIOD_DURATION_MS
    }

    previousIsSearching = searching

    return gracePeriodEndsAt
  })

  createEffect(
    () => {
      const endsAt = graceEndsAt()

      return !readIsSearching() && endsAt !== null && now() < endsAt
    },
    (isActive) => {
      if (!isActive) {
        return undefined
      }

      const interval = globalThis.setInterval(() => {
        setNow(Date.now())
      }, GRACE_PERIOD_TICK_MS)

      return () => {
        globalThis.clearInterval(interval)
      }
    },
  )

  return createMemo(() => {
    const endsAt = graceEndsAt()

    if (readIsSearching()) {
      return false
    }

    return endsAt !== null && now() < endsAt
  })
}
