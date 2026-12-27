import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { hashKey, useQuery, useQueryClient } from '@tanstack/react-query'

import { type ChampionSummary, useChampions } from '@/core/http/ddragon'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import {
  accountLoadoutDescriptor,
  bannableChampionIdsDescriptor,
  champSelectSessionDescriptor,
  createLcuQueryOptions,
  gameflowSessionDescriptor,
  gameQueuesDescriptor,
  pickableChampionIdsDescriptor,
  subsetChampionListDescriptor,
  type SummonerSpell,
  summonerSpellsDescriptor,
  wardSkinsDescriptor,
  watchLcu,
} from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import {
  type ChampSelectAction,
  type ChampSelectMember,
  type ChampSelectPhase,
  type ChampSelectSession,
  createChampSelectPatch,
  deriveChampSelectState,
  readClockKey,
  readPatchTarget,
} from '@/features/champ-select/champ-select-actions'
import {
  type ChampionSwapCall,
  type MySelectionPatch,
  patchChampSelectAction,
  patchMySelection,
  patchWardSkin,
  postChampionSwap,
  swapBenchChampion,
} from '@/features/champ-select/champ-select-mutations'
import { canChangeLoadout, contradictsQueue, findLocalMember } from '@/features/champ-select/loadout-access'
import {
  hasRuneMap,
  isMayhemSession,
  isRunePhaseLocked,
  isSameRuneTarget,
  type LiveRuneTarget,
  readGameModes,
  readRuneTarget,
  resolveChampSelectMap,
  runeSuppression,
  type RuneTarget,
} from '@/features/champ-select/rune-target'
import { isLocalPlayer } from '@/features/champ-select/save-context'
import { type GameMode } from '@/features/modes/mode-engine'
import { MULTITEAM_LOBBY_CONFIG } from '@/features/modes/multiteam-lobby'
import { useCountdown } from '@/hooks/use-countdown'

import { type ChampSelectContextIds, useChampSelectContext } from './use-champ-select-context'

import type { ChampSelectTrade, WardSkin } from '@/core/lcu/parsers/champ-select'
import type { GameQueue } from '@/core/lcu/parsers/game-queues'
import type { GameflowSession } from '@/core/lcu/parsers/gameflow'
import type { CellId, ChampionId as ChampionIdType, SpellId } from '@/core/types/branded'

const SESSION_QUERY_HASH = hashKey(champSelectSessionDescriptor.queryKey)
const GAMEFLOW_QUERY_HASH = hashKey(gameflowSessionDescriptor.queryKey)
const RUNE_QUERIES = new Set([SESSION_QUERY_HASH, GAMEFLOW_QUERY_HASH, hashKey(gameQueuesDescriptor.queryKey)])

export interface ChampSelectAramState {
  bench: ChampionIdType[]
  cards: ChampionIdType[]
  error: string | null
  isLoading: boolean
  // A card picks and locks its champion at once, as the client's does
  pickCard: (championId: ChampionIdType) => Promise<boolean>
  swapBench: (championId: ChampionIdType) => Promise<boolean>
}

export interface ChampSelectSelectionState {
  championId: ChampionIdType | null
  skinId: number | null
  spell1Id: SpellId | null
  spell2Id: SpellId | null
  wardSkinId: number | null
}

export type ChampSelectSelectionPatch = MySelectionPatch & { wardSkinId?: number }

export interface UseChampSelectResult {
  actions: ChampSelectAction[][]
  aram: ChampSelectAramState
  banChampion: (championId: ChampionIdType) => Promise<boolean>
  bannableChampionIds: ChampionIdType[]
  bannedChampions: ChampionIdType[]
  beginRuneWrite: () => () => boolean
  benchChampionIds: ChampionIdType[]
  champions: ChampionSummary[]
  // Skin, spells and ward, shown at once and taken back if the client refuses them
  changeSelection: (patch: ChampSelectSelectionPatch, isWanted?: () => boolean) => Promise<boolean>
  currentAction: ChampSelectAction | null
  dataError: string | null
  enemyTeam: ChampSelectMember[]
  error: string | null
  // The LCU's game mode (CLASSIC, ARAM, CHERRY…), from the queue or the game since the session has none. Undefined while
  // Nothing says it
  gameMode: string | undefined
  isAram: boolean
  isArena: boolean
  isLoading: boolean
  // Whether all that say the mode say the same one, and one the queue may be of
  isModeClear: boolean
  isMyTurn: boolean
  localPlayerCellId: CellId | null
  lockInChampion: () => Promise<boolean>
  mode: GameMode
  phase: ChampSelectPhase
  runeTarget: RuneTarget
  pickableChampionIds: ChampionIdType[]
  selectChampionForTurn: (championId: ChampionIdType) => Promise<boolean>
  selectedChampion: ChampionIdType | null
  selection: ChampSelectSelectionState
  session: ChampSelectSession | null
  // Arena's players a team, 0 for two-team modes: the client's team is the local player's, the rest are rivals
  subteamSize: number
  summonerSpells: SummonerSpell[]
  swapChampion: (tradeId: number, call: ChampionSwapCall) => Promise<boolean>
  team: ChampSelectMember[]
  timer: number
  // The champion trades with each ally, while picks and finalization run
  trades: ChampSelectTrade[]
  wardSkins: WardSkin[]
  watchRuneTarget: () => LiveRuneTarget
}

interface SelectionOverride {
  skinId?: number
  spell1Id?: SpellId
  spell2Id?: SpellId
  wardSkinId?: number
}

export function useChampSelect(): UseChampSelectResult & { context: ChampSelectContextIds } {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()

  const sessionQuery = useQuery(createLcuQueryOptions(champSelectSessionDescriptor, transport))
  const subsetListQuery = useQuery(createLcuQueryOptions(subsetChampionListDescriptor, transport))
  const spellsQuery = useQuery(createLcuQueryOptions(summonerSpellsDescriptor, transport))
  const pickableChampionIdsQuery = useQuery(createLcuQueryOptions(pickableChampionIdsDescriptor, transport))
  const bannableChampionIdsQuery = useQuery(createLcuQueryOptions(bannableChampionIdsDescriptor, transport))
  const championsQuery = useChampions()
  const queuesQuery = useQuery(createLcuQueryOptions(gameQueuesDescriptor, transport))

  const gameflowQuery = useQuery(createLcuQueryOptions(gameflowSessionDescriptor, transport))

  // A snapshot can supply the initial value. Once known, only live updates may replace it through the observer.
  useLcuObserverSync({ ...champSelectSessionDescriptor, isUpdatesOnly: sessionQuery.isSuccess }, transport)
  useLcuObserverSync({ ...gameflowSessionDescriptor, isUpdatesOnly: gameflowQuery.isSuccess, supersedesReads: true }, transport)
  useLcuObserverSync(subsetChampionListDescriptor, transport)
  // Arena de Valentía deals its champions as champ select starts, by changing this list
  useLcuObserverSync(pickableChampionIdsDescriptor, transport)

  const session = sessionQuery.data ?? null
  const queueId = session?.queueId
  // The session carries no game mode, and Arena's variants come with new queue ids: the queue's own says CHERRY
  const queue = queuesQuery.data?.find(({ id }) => {
    return id === queueId
  })
  const [suppression, setSuppression] = useState<GameflowSession | null>(null)
  const map = resolveChampSelectMap({
    gameflow: gameflowQuery.data ?? null,
    isLoading: gameflowQuery.isLoading || queuesQuery.isLoading,
    previous: suppression,
    queue,
    session,
  })
  const { mode } = map
  const gameModes = readGameModes({ gameflow: gameflowQuery.data ?? null, queue, session })
  const game = { gameMode: gameModes[0], isAram: mode === 'aram', isArena: mode === 'arena', session }
  const context = useChampSelectContext(game)
  // The client's teams of 2, or of 3 in the queues it lists, which match its multiteam lobby's table
  const subteamSize = mode === 'arena' ? (MULTITEAM_LOBBY_CONFIG[queueId ?? 0]?.playerSlotCount ?? 2) : 0
  // Memoized so React Compiler sees it frozen: reading it further down keeps the hook's memoization
  const derived = useMemo(() => {
    return deriveChampSelectState(session, subteamSize)
  }, [session, subteamSize])

  const localMember = derived.team.find((member) => {
    return member.cellId === derived.localPlayerCellId
  })

  const localSummonerId = localMember?.summonerId ?? 0
  const wardSkinsQuery = useQuery({
    ...createLcuQueryOptions(wardSkinsDescriptor(localSummonerId), transport),
    enabled: Boolean(transport) && localSummonerId > 0,
  })
  const loadoutQuery = useQuery(createLcuQueryOptions(accountLoadoutDescriptor, transport))
  const loadoutId = loadoutQuery.data?.id

  // Local overrides: instant feedback for selections that the session confirms later.
  const [previewOverride, setPreviewOverride] = useState<ChampionIdType | null>(null)
  const [selectionOverride, setSelectionOverride] = useState<SelectionOverride>({})
  const { spell1Id, spell2Id, ...otherOverrides } = selectionOverride
  const [selectionId, setSelectionId] = useState(context.id)
  const activeId = useRef<number | null>(context.id)
  const [error, setError] = useState<string | null>(null)
  const [aramError, setAramError] = useState<string | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const currentActionId = derived.currentAction?.id ?? null
  const [previewActionId, setPreviewActionId] = useState(currentActionId)

  // A hover belongs to its action: the champion banned a turn ago is no pick
  if (previewActionId !== currentActionId) {
    setPreviewActionId(currentActionId)
    setPreviewOverride(null)
  }

  // Reconnecting can replace the player or game without an empty session in between.
  if (selectionId !== context.id) {
    setSelectionId(context.id)
    setPreviewOverride(null)
    setSelectionOverride({})
  } else if (
    spell1Id !== undefined &&
    spell2Id !== undefined &&
    localMember?.spell1Id === spell1Id &&
    localMember.spell2Id === spell2Id
  ) {
    // Once the client echoes both spells, its next pair takes precedence.
    setSelectionOverride(otherOverrides)
  }

  useLayoutEffect(() => {
    activeId.current = context.id

    return () => {
      activeId.current = null
    }
  }, [context.id])

  // A ban starts empty: the champion the player declared is no ban
  const sessionSelectedChampion =
    derived.currentAction?.type === 'ban'
      ? derived.currentAction.championId || null
      : derived.currentAction?.championId || localMember?.championPickIntent || localMember?.championId || null
  const hoveredChampion = (previewOverride ?? sessionSelectedChampion) || null
  // A champion banned meanwhile is no choice anymore
  const selectedChampion =
    hoveredChampion !== null && derived.bannedChampions.includes(hoveredChampion) ? null : hoveredChampion

  const selection: ChampSelectSelectionState = {
    championId: selectedChampion,
    skinId: selectionOverride.skinId ?? localMember?.selectedSkinId ?? null,
    spell1Id: context.isChecking ? null : (spell1Id ?? localMember?.spell1Id ?? null),
    spell2Id: context.isChecking ? null : (spell2Id ?? localMember?.spell2Id ?? null),
    wardSkinId: selectionOverride.wardSkinId ?? loadoutQuery.data?.wardSkinId ?? wardSkinsQuery.data?.[0]?.id ?? null,
  }

  const countdown = useCountdown(session ? derived.timer : 0, undefined, readClockKey(session))
  const liveTimer = countdown.remaining

  const invalidateSession = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: champSelectSessionDescriptor.queryKey })
  }, [queryClient])

  const runActionPatch = useCallback(
    async (completed: boolean, championId: ChampionIdType | null): Promise<boolean> => {
      if (!transport) {
        return false
      }

      const patch = createChampSelectPatch({ selectedChampion: championId, session }, completed)

      if (!patch) {
        setError(completed ? 'champSelect.errors.selectChampionBeforeLockingIn' : 'champSelect.errors.notYourTurn')

        return false
      }

      setError(null)
      setIsMutating(true)

      try {
        const ok = await patchChampSelectAction(transport, readPatchTarget(session, completed)?.id ?? 0, patch)

        if (!ok) {
          setError('errors.generic')
        }

        invalidateSession()

        return ok
      } catch {
        setError('errors.generic')

        return false
      } finally {
        setIsMutating(false)
      }
    },
    [invalidateSession, session, transport],
  )

  const selectChampionForTurn = useCallback(
    async (championId: ChampionIdType): Promise<boolean> => {
      // Outside the local turn the hover goes to the pending pick, which declares the intent
      if (!derived.isMyTurn && !derived.intentAction) {
        setError('champSelect.errors.notYourTurn')

        return false
      }

      setPreviewOverride(championId)

      return runActionPatch(false, championId)
    },
    [derived.intentAction, derived.isMyTurn, runActionPatch],
  )

  const lockInChampion = useCallback(async (): Promise<boolean> => {
    return runActionPatch(true, selectedChampion)
  }, [runActionPatch, selectedChampion])

  const banChampion = useCallback(
    async (championId: ChampionIdType): Promise<boolean> => {
      if (!derived.currentAction || !derived.isMyTurn || derived.currentAction.type !== 'ban') {
        setError('champSelect.errors.notYourTurn')

        return false
      }

      setPreviewOverride(championId)

      return runActionPatch(true, championId)
    },
    [derived.currentAction, derived.isMyTurn, runActionPatch],
  )

  const pickCard = useCallback(
    async (championId: ChampionIdType): Promise<boolean> => {
      return runActionPatch(true, championId)
    },
    [runActionPatch],
  )

  const swapBench = useCallback(
    async (championId: ChampionIdType): Promise<boolean> => {
      if (!transport || !derived.benchChampionIds.includes(championId)) {
        setAramError('champSelect.errors.championNotOnBench')

        return false
      }

      setAramError(null)
      setIsMutating(true)

      try {
        const ok = await swapBenchChampion(transport, championId)

        if (!ok) {
          setAramError('errors.generic')
        }

        invalidateSession()

        return ok
      } catch {
        setAramError('errors.generic')

        return false
      } finally {
        setIsMutating(false)
      }
    },
    [derived.benchChampionIds, invalidateSession, transport],
  )

  const changeSelection = useCallback(
    async (patch: ChampSelectSelectionPatch, isWanted?: () => boolean): Promise<boolean> => {
      if (!transport || activeId.current !== context.id) {
        return false
      }

      const { wardSkinId, ...mySelection } = patch

      async function saveWardSkin(id: number | undefined) {
        if (id === undefined) {
          return true
        }

        if (!transport || !loadoutId || !(await patchWardSkin(transport, loadoutId, id))) {
          return false
        }

        void queryClient.invalidateQueries({ queryKey: accountLoadoutDescriptor.queryKey })

        return true
      }

      const override: SelectionOverride = {
        skinId: patch.selectedSkinId,
        spell1Id: patch.spell1Id,
        spell2Id: patch.spell2Id,
        wardSkinId: patch.wardSkinId,
      }
      const changed = Object.fromEntries(
        Object.entries(override).filter(([, value]) => {
          return value !== undefined
        }),
      )

      function takeBack() {
        if (activeId.current !== context.id) {
          return
        }

        setSelectionOverride((current) => {
          return Object.fromEntries(
            Object.entries(current).filter(([key]) => {
              return !(key in changed)
            }),
          )
        })

        setError('errors.generic')
      }

      setSelectionOverride((current) => {
        return { ...current, ...changed }
      })

      try {
        const results = await Promise.all([
          Object.keys(mySelection).length > 0 ? patchMySelection(transport, mySelection, isWanted) : true,
          saveWardSkin(wardSkinId),
        ])
        const ok = results.every(Boolean)

        if (!ok) {
          takeBack()
        }

        return ok
      } catch {
        takeBack()

        return false
      }
    },
    [context.id, loadoutId, queryClient, transport],
  )

  const swapChampion = useCallback(
    async (tradeId: number, call: ChampionSwapCall): Promise<boolean> => {
      if (!transport) {
        return false
      }

      try {
        const ok = await postChampionSwap(transport, tradeId, call)

        invalidateSession()

        return ok
      } catch {
        return false
      }
    },
    [invalidateSession, transport],
  )

  // Keep the last lock across tabs. A new phase can allow the next tap, never resume an interrupted write.
  const runePhase = useRef<{ locked: boolean; pending?: Promise<unknown>; suppressed: boolean }>({
    locked: false,
    suppressed: false,
  })
  const runeUpdates = useRef(0)
  const mapUpdates = useRef(0)
  const noteRunePhase = useCallback(
    (next: ChampSelectSession | null) => {
      if (isRunePhaseLocked(next)) {
        const query = queryClient.getQueryCache().find({ queryKey: champSelectSessionDescriptor.queryKey })

        runePhase.current = {
          locked: true,
          pending: query?.state.fetchStatus === 'fetching' ? query.promise : undefined,
          suppressed: runePhase.current.suppressed,
        }
      } else if (runePhase.current.locked && canChangeLoadout(next)) {
        runePhase.current.locked = false
        runePhase.current.pending = undefined
      }
    },
    [queryClient],
  )

  useEffect(() => {
    // The initial snapshot also reaches the cache as a manual success. Only an update can reopen it that way.
    const updates = transport?.observe(
      champSelectSessionDescriptor.path,
      ({ content, status }) => {
        const next = status >= 200 && status < 300 ? champSelectSessionDescriptor.parse(content) : null

        if (canChangeLoadout(next)) {
          runeUpdates.current += 1
          noteRunePhase(next)
        }
      },
      { isUpdatesOnly: true },
    )
    let previous: GameflowSession | null = null

    function syncRunes(queryHash?: string) {
      const next = queryClient.getQueryData<ChampSelectSession>(champSelectSessionDescriptor.queryKey) ?? null
      const gameflow = queryClient.getQueryData<GameflowSession>(gameflowSessionDescriptor.queryKey) ?? null

      if (queryHash === GAMEFLOW_QUERY_HASH && hasRuneMap(next, gameflow)) {
        mapUpdates.current += 1
      }

      previous = runeSuppression(next, gameflow, previous)
      setSuppression(previous)

      const { suppressesRunes } = resolveChampSelectMap({
        gameflow,
        isLoading: false,
        previous,
        queue: queryClient.getQueryData<GameQueue[]>(gameQueuesDescriptor.queryKey)?.find(({ id }) => {
          return id === next?.queueId
        }),
        session: next,
      })

      // Even a suppression that ends before React renders invalidates the previous tap.
      if (suppressesRunes !== runePhase.current.suppressed) {
        runePhase.current = { ...runePhase.current, suppressed: suppressesRunes }
      }

      return { next, suppressesRunes }
    }

    syncRunes()

    const stop = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || !RUNE_QUERIES.has(event.query.queryHash) || event.action.type !== 'success') {
        return
      }

      const { next, suppressesRunes } = syncRunes(event.query.queryHash)

      if (event.query.queryHash !== SESSION_QUERY_HASH) {
        return
      }

      if (event.action.manual && suppressesRunes && next) {
        void queryClient.cancelQueries({ exact: true, queryKey: champSelectSessionDescriptor.queryKey })
      }

      const { pending } = runePhase.current

      if (event.action.manual ? isRunePhaseLocked(next) : !pending || pending !== event.query.promise) {
        noteRunePhase(next)
      }
    })

    return () => {
      stop()

      void updates
        ?.then((unsubscribe) => {
          unsubscribe()
        })
        .catch(() => {})
    }
  }, [noteRunePhase, queryClient, transport])

  function beginRuneWrite() {
    const phase = runePhase.current

    return () => {
      return (
        !map.suppressesRunes &&
        phase === runePhase.current &&
        !phase.locked &&
        !phase.suppressed &&
        activeId.current === context.id
      )
    }
  }

  function watchRuneTarget(): LiveRuneTarget {
    const phase = runePhase.current
    const liveSession = watchLcu(champSelectSessionDescriptor, transport)
    const liveGameflow = watchLcu(gameflowSessionDescriptor, transport)

    // A private veto governs the next tap too, unless this selection has heard something newer about that resource.
    function isCurrent(gameId: number | null | undefined, unchanged: boolean) {
      return (
        unchanged &&
        activeId.current === context.id &&
        phase === runePhase.current &&
        (!gameId || !session?.gameId || gameId === session.gameId)
      )
    }

    const live: LiveRuneTarget = {
      isStill: (target) => {
        // It only adds to the session: while it says nothing, what the screen has stays good
        const gameflows = liveGameflow.said.length > 0 ? liveGameflow.said : [null]

        return liveSession.said.every((said) => {
          return (
            said !== null &&
            !isRunePhaseLocked(said) &&
            gameflows.every((gameflow) => {
              const saidMap = resolveChampSelectMap({
                gameflow: gameflow ?? gameflowQuery.data ?? null,
                isLoading: false,
                queue: queuesQuery.data?.find(({ id }) => {
                  return id === said.queueId
                }),
                session: said,
              })

              return isSameRuneTarget(readRuneTarget(said, saidMap), target)
            })
          )
        })
      },
      refreshMap: async () => {
        const { queryKey } = gameflowSessionDescriptor
        const version = mapUpdates.current

        await liveGameflow.refresh().catch(() => {})

        const latest = liveGameflow.said.at(-1) ?? null

        if (isCurrent(latest?.gameId, mapUpdates.current === version) && runeSuppression(session, latest)) {
          queryClient.setQueryData(queryKey, latest)
          void queryClient.cancelQueries({ exact: true, queryKey })
        }
      },
      refreshSession: async () => {
        const updates = runeUpdates.current
        const { queryKey } = champSelectSessionDescriptor
        const version = queryClient.getQueryState(queryKey)?.dataUpdateCount

        await liveSession.refresh()

        const latest = liveSession.said.at(-1) ?? null
        const unchanged = queryClient.getQueryState(queryKey)?.dataUpdateCount === version

        if (latest && isMayhemSession(latest) && isCurrent(latest.gameId, unchanged)) {
          queryClient.setQueryData(queryKey, latest)
          void queryClient.cancelQueries({ exact: true, queryKey })
        }

        // A superseded answer still vetoes this attempt in isStill, but cannot block the next tap.
        if (phase !== runePhase.current || updates !== runeUpdates.current || activeId.current !== context.id) {
          return
        }

        if (
          isRunePhaseLocked(latest) ||
          (phase.locked &&
            isLocalPlayer(latest, session && findLocalMember(session)) &&
            live.isStill(readRuneTarget(session, map)))
        ) {
          noteRunePhase(latest)
        }
      },
      stop: () => {
        liveSession.stop()
        liveGameflow.stop()
      },
    }

    return live
  }

  const dataError = championsQuery.error || spellsQuery.error || sessionQuery.error ? 'errors.generic' : null

  return {
    ...game,
    actions: derived.actions,
    aram: {
      bench: derived.benchChampionIds,
      cards: subsetListQuery.data ?? [],
      error: aramError,
      isLoading: isMutating || subsetListQuery.isLoading,
      pickCard,
      swapBench,
    },
    banChampion,
    bannableChampionIds: bannableChampionIdsQuery.data ?? [],
    bannedChampions: derived.bannedChampions,
    beginRuneWrite,
    benchChampionIds: derived.benchChampionIds,
    champions: championsQuery.data ?? [],
    changeSelection,
    context,
    currentAction: derived.currentAction,
    dataError,
    enemyTeam: derived.enemyTeam,
    error,
    isLoading: sessionQuery.isLoading || championsQuery.isLoading,
    isModeClear:
      gameModes.length < 2 &&
      !gameModes.some((gameMode) => {
        return contradictsQueue(queueId, gameMode)
      }),
    isMyTurn: derived.isMyTurn,
    localPlayerCellId: derived.localPlayerCellId,
    lockInChampion,
    mode,
    phase: derived.phase,
    pickableChampionIds: pickableChampionIdsQuery.data ?? [],
    runeTarget: readRuneTarget(session, map),
    selectChampionForTurn,
    selectedChampion,
    selection,
    subteamSize,
    summonerSpells: spellsQuery.data ?? [],
    swapChampion,
    team: derived.team,
    timer: liveTimer,
    trades: sessionQuery.data?.trades ?? [],
    wardSkins: wardSkinsQuery.data ?? [],
    watchRuneTarget,
  }
}
