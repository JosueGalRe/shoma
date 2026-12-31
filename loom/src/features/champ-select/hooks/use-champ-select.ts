import { createEffect, createMemo, createRenderEffect, createSignal } from 'solid-js'

import { hashKey, useQueryClient } from '@tanstack/solid-query'

import { localizeSummonerSpells, useLocalizedSummonerSpells } from '@/core/http/cdragon'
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
import { useQuery } from '@/core/query'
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
import { readQueryData } from '@/features/champ-select/query-utils'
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

import { useBannableChampionIds } from './use-bannable-champion-ids'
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

  const sessionQuery = useQuery(() => {
    return createLcuQueryOptions(champSelectSessionDescriptor, transport())
  })
  const subsetListQuery = useQuery(() => {
    return createLcuQueryOptions(subsetChampionListDescriptor, transport())
  })
  const spellsQuery = useQuery(() => {
    return createLcuQueryOptions(summonerSpellsDescriptor, transport())
  })
  const localizedSpellsQuery = useLocalizedSummonerSpells()
  const pickableChampionIdsQuery = useQuery(() => {
    return createLcuQueryOptions(pickableChampionIdsDescriptor, transport())
  })
  const championsQuery = useChampions()
  const queuesQuery = useQuery(() => {
    return createLcuQueryOptions(gameQueuesDescriptor, transport())
  })
  const gameflowQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowSessionDescriptor, transport())
  })

  // A snapshot can supply the initial value. Once known, only live updates may replace it through the observer.
  useLcuObserverSync(() => {
    return { ...champSelectSessionDescriptor, isUpdatesOnly: sessionQuery.isSuccess }
  }, transport)

  useLcuObserverSync(() => {
    return { ...gameflowSessionDescriptor, isUpdatesOnly: gameflowQuery.isSuccess, supersedesReads: true }
  }, transport)

  useLcuObserverSync(subsetChampionListDescriptor, transport)
  // Arena de Valentía deals its champions as champ select starts, by changing this list
  useLcuObserverSync(pickableChampionIdsDescriptor, transport)
  useLcuObserverSync({ ...bannableChampionIdsDescriptor, isUpdatesOnly: true, supersedesReads: true }, transport)

  const session = createMemo(() => {
    return readQueryData(sessionQuery) ?? null
  })
  const queueId = createMemo(() => {
    return session()?.queueId
  })
  // The session carries no game mode, and Arena's variants come with new queue ids: the queue's own says CHERRY
  const queue = createMemo(() => {
    return readQueryData(queuesQuery)?.find(({ id }) => {
      return id === queueId()
    })
  })
  const [suppression, setSuppression] = createSignal<GameflowSession | null>(null)
  const map = createMemo(() => {
    return resolveChampSelectMap({
      gameflow: readQueryData(gameflowQuery) ?? null,
      isLoading: gameflowQuery.isLoading || queuesQuery.isLoading,
      previous: suppression(),
      queue: queue(),
      session: session(),
    })
  })
  const gameModes = createMemo(() => {
    return readGameModes({ gameflow: readQueryData(gameflowQuery) ?? null, queue: queue(), session: session() })
  })
  const game = {
    get gameMode() {
      return gameModes()[0]
    },
    get isAram() {
      return map().mode === 'aram'
    },
    get isArena() {
      return map().mode === 'arena'
    },
    get session() {
      return session()
    },
  }
  const context = useChampSelectContext(game)
  // The client's teams of 2, or of 3 in the queues it lists, which match its multiteam lobby's table
  const subteamSize = createMemo(() => {
    return map().mode === 'arena' ? (MULTITEAM_LOBBY_CONFIG[queueId() ?? 0]?.playerSlotCount ?? 2) : 0
  })
  const derived = createMemo(() => {
    return deriveChampSelectState(session(), subteamSize())
  })
  const localMember = createMemo(() => {
    const currentDerived = derived()

    return currentDerived.team.find((member) => {
      return member.cellId === currentDerived.localPlayerCellId
    })
  })

  const localSummonerId = createMemo(() => {
    return localMember()?.summonerId ?? 0
  })
  const wardSkinsQuery = useQuery(() => {
    const currentTransport = transport()
    const summonerId = localSummonerId()

    return {
      ...createLcuQueryOptions(wardSkinsDescriptor(summonerId), currentTransport),
      enabled: Boolean(currentTransport) && summonerId > 0,
    }
  })
  const loadoutQuery = useQuery(() => {
    return createLcuQueryOptions(accountLoadoutDescriptor, transport())
  })
  const loadoutId = createMemo(() => {
    return readQueryData(loadoutQuery)?.id
  })

  // Local overrides: instant feedback for selections that the session confirms later.
  const currentActionId = createMemo(() => {
    return derived().currentAction?.id ?? null
  })
  // A hover belongs to its action and context: the champion banned a turn ago is no pick.
  const previewResetKey = createMemo(() => {
    return `${context.id}:${currentActionId() ?? ''}`
  })
  const bannableChampionIds = useBannableChampionIds(transport, () => {
    return session()?.timer?.phase === 'BAN_PICK' && derived().currentAction?.type === 'ban' ? previewResetKey() : null
  })
  const [previewOverride, setPreviewOverride] = createSignal<ChampionIdType | null>(() => {
    previewResetKey()

    return null
  })
  // Reconnecting can replace the player or game without an empty session in between.
  const [selectionOverrideState, setSelectionOverrideState] = createSignal<{
    contextId: number
    value: SelectionOverride
  }>((prev) => {
    const currentContextId = context.id
    const member = localMember()
    const memberSpell1 = member?.spell1Id
    const memberSpell2 = member?.spell2Id

    if (!prev || prev.contextId !== currentContextId) {
      return { contextId: currentContextId, value: {} }
    }

    const { spell1Id, spell2Id, ...otherOverrides } = prev.value

    // Once the client echoes both spells, its next pair takes precedence.
    if (spell1Id !== undefined && spell2Id !== undefined && memberSpell1 === spell1Id && memberSpell2 === spell2Id) {
      return { contextId: currentContextId, value: otherOverrides }
    }

    return prev
  })
  const selectionOverride = () => {
    return selectionOverrideState().value
  }

  let activeId: number | null = null
  const [error, setError] = createSignal<string | null>(null)
  const [aramError, setAramError] = createSignal<string | null>(null)
  const [isMutating, setIsMutating] = createSignal(false)

  createRenderEffect(
    () => {
      return context.id
    },
    (currentId) => {
      activeId = currentId

      return () => {
        activeId = null
      }
    },
  )

  // A ban starts empty: the champion the player declared is no ban
  const sessionSelectedChampion = createMemo(() => {
    const { currentAction } = derived()
    const member = localMember()

    return currentAction?.type === 'ban'
      ? currentAction.championId || null
      : currentAction?.championId || member?.championPickIntent || member?.championId || null
  })
  const selectedChampion = createMemo(() => {
    const hoveredChampion = (previewOverride() ?? sessionSelectedChampion()) || null

    // A champion banned meanwhile is no choice anymore
    return hoveredChampion !== null && derived().bannedChampions.includes(hoveredChampion) ? null : hoveredChampion
  })

  const selection: ChampSelectSelectionState = {
    get championId() {
      return selectedChampion()
    },
    get skinId() {
      return selectionOverride().skinId ?? localMember()?.selectedSkinId ?? null
    },
    get spell1Id() {
      return context.isChecking ? null : (selectionOverride().spell1Id ?? localMember()?.spell1Id ?? null)
    },
    get spell2Id() {
      return context.isChecking ? null : (selectionOverride().spell2Id ?? localMember()?.spell2Id ?? null)
    },
    get wardSkinId() {
      return (
        selectionOverride().wardSkinId ??
        readQueryData(loadoutQuery)?.wardSkinId ??
        readQueryData(wardSkinsQuery)?.[0]?.id ??
        null
      )
    },
  }

  const [resyncNonce, setResyncNonce] = createSignal(0)
  const countdown = useCountdown(
    () => {
      return session() ? derived().timer : 0
    },
    undefined,
    () => {
      return `${readClockKey(session())}:${resyncNonce()}`
    },
  )

  function invalidateSession() {
    void queryClient.invalidateQueries({ queryKey: champSelectSessionDescriptor.queryKey })
  }

  function resyncSession() {
    void queryClient
      .refetchQueries({ exact: true, queryKey: champSelectSessionDescriptor.queryKey })
      .then(() => {
        setResyncNonce((count) => {
          return count + 1
        })
      })
      .catch(() => {
        // Next visibility resume or LCU update will retry.
      })
  }

  function handleVisibilityChange() {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      resyncSession()
    }
  }

  // Resynchronize the champ-select session and timer with the League client when returning from background.
  createEffect(transport, (activeTransport) => {
    if (!activeTransport) {
      return undefined
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    if (typeof globalThis.addEventListener === 'function') {
      globalThis.addEventListener('pageshow', resyncSession)
    }

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }

      if (typeof globalThis.removeEventListener === 'function') {
        globalThis.removeEventListener('pageshow', resyncSession)
      }
    }
  })

  async function runActionPatch(completed: boolean, championId: ChampionIdType | null): Promise<boolean> {
    const currentTransport = transport()
    const currentSession = session()

    if (!currentTransport) {
      return false
    }

    const patch = createChampSelectPatch({ selectedChampion: championId, session: currentSession }, completed)

    if (!patch) {
      setError(completed ? 'champSelect.errors.selectChampionBeforeLockingIn' : 'champSelect.errors.notYourTurn')

      return false
    }

    setError(null)
    setIsMutating(true)

    try {
      const ok = await patchChampSelectAction(currentTransport, readPatchTarget(currentSession, completed)?.id ?? 0, patch)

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
  }

  async function selectChampionForTurn(championId: ChampionIdType): Promise<boolean> {
    const currentDerived = derived()

    // Outside the local turn the hover goes to the pending pick, which declares the intent
    if (!currentDerived.isMyTurn && !currentDerived.intentAction) {
      setError('champSelect.errors.notYourTurn')

      return false
    }

    setPreviewOverride(championId)

    return runActionPatch(false, championId)
  }

  async function lockInChampion(): Promise<boolean> {
    return runActionPatch(true, selectedChampion())
  }

  async function banChampion(championId: ChampionIdType): Promise<boolean> {
    const currentDerived = derived()

    if (!currentDerived.currentAction || !currentDerived.isMyTurn || currentDerived.currentAction.type !== 'ban') {
      setError('champSelect.errors.notYourTurn')

      return false
    }

    setPreviewOverride(championId)

    return runActionPatch(true, championId)
  }

  async function pickCard(championId: ChampionIdType): Promise<boolean> {
    return runActionPatch(true, championId)
  }

  async function swapBench(championId: ChampionIdType): Promise<boolean> {
    const currentTransport = transport()

    if (!currentTransport || !derived().benchChampionIds.includes(championId)) {
      setAramError('champSelect.errors.championNotOnBench')

      return false
    }

    setAramError(null)
    setIsMutating(true)

    try {
      const ok = await swapBenchChampion(currentTransport, championId)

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
  }

  async function changeSelection(patch: ChampSelectSelectionPatch, isWanted?: () => boolean): Promise<boolean> {
    const currentTransport = transport()
    const startContextId = context.id
    const currentLoadoutId = loadoutId()

    if (!currentTransport || activeId !== startContextId) {
      return false
    }

    const { wardSkinId, ...mySelection } = patch

    async function saveWardSkin(id: number | undefined) {
      if (id === undefined) {
        return true
      }

      if (!currentTransport || !currentLoadoutId || !(await patchWardSkin(currentTransport, currentLoadoutId, id))) {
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
      if (activeId !== startContextId) {
        return
      }

      setSelectionOverrideState((current) => {
        return {
          contextId: current.contextId,
          value: Object.fromEntries(
            Object.entries(current.value).filter(([key]) => {
              return !(key in changed)
            }),
          ),
        }
      })

      setError('errors.generic')
    }

    setSelectionOverrideState((current) => {
      return { contextId: startContextId, value: { ...current.value, ...changed } }
    })

    try {
      const results = await Promise.all([
        Object.keys(mySelection).length > 0 ? patchMySelection(currentTransport, mySelection, isWanted) : true,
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
  }

  async function swapChampion(tradeId: number, call: ChampionSwapCall): Promise<boolean> {
    const currentTransport = transport()

    if (!currentTransport) {
      return false
    }

    try {
      const ok = await postChampionSwap(currentTransport, tradeId, call)

      invalidateSession()

      return ok
    } catch {
      return false
    }
  }

  // Keep the last lock across tabs. A new phase can allow the next tap, never resume an interrupted write.
  let runePhase: { locked: boolean; pending?: Promise<unknown>; suppressed: boolean } = {
    locked: false,
    suppressed: false,
  }
  let runeUpdates = 0
  let mapUpdates = 0

  function noteRunePhase(next: ChampSelectSession | null) {
    if (isRunePhaseLocked(next)) {
      const query = queryClient.getQueryCache().find({ queryKey: champSelectSessionDescriptor.queryKey })

      runePhase = {
        locked: true,
        pending: query?.state.fetchStatus === 'fetching' ? query.promise : undefined,
        suppressed: runePhase.suppressed,
      }
    } else if (runePhase.locked && canChangeLoadout(next)) {
      runePhase.locked = false
      runePhase.pending = undefined
    }
  }

  createEffect(transport, (currentTransport) => {
    // The initial snapshot also reaches the cache as a manual success. Only an update can reopen it that way.
    const updates = currentTransport?.observe(
      champSelectSessionDescriptor.path,
      ({ content, status }) => {
        const next = status >= 200 && status < 300 ? champSelectSessionDescriptor.parse(content) : null

        if (canChangeLoadout(next)) {
          runeUpdates += 1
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
        mapUpdates += 1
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

      // Even a suppression that ends before rendering invalidates the previous tap.
      if (suppressesRunes !== runePhase.suppressed) {
        runePhase = { ...runePhase, suppressed: suppressesRunes }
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

      const { pending } = runePhase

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
        .catch(() => {
          // Ignore cleanup errors.
        })
    }
  })

  function beginRuneWrite() {
    const phase = runePhase
    const startContextId = context.id

    return () => {
      return !map().suppressesRunes && phase === runePhase && !phase.locked && !phase.suppressed && activeId === startContextId
    }
  }

  function watchRuneTarget(): LiveRuneTarget {
    const phase = runePhase
    const startContextId = context.id
    const currentTransport = transport()
    const liveSession = watchLcu(champSelectSessionDescriptor, currentTransport)
    const liveGameflow = watchLcu(gameflowSessionDescriptor, currentTransport)

    // A private veto governs the next tap too, unless this selection has heard something newer about that resource.
    function isCurrent(gameId: number | null | undefined, unchanged: boolean) {
      const currentSession = session()

      return (
        unchanged &&
        activeId === startContextId &&
        phase === runePhase &&
        (!gameId || !currentSession?.gameId || gameId === currentSession.gameId)
      )
    }

    const live: LiveRuneTarget = {
      isStill: (target) => {
        // It only adds to the session: while it says nothing, what the screen has stays good
        const gameflows = liveGameflow.said.length > 0 ? liveGameflow.said : [null]
        const currentGameflow = readQueryData(gameflowQuery) ?? null
        const currentQueues = readQueryData(queuesQuery)

        return liveSession.said.every((said) => {
          return (
            said !== null &&
            !isRunePhaseLocked(said) &&
            gameflows.every((gameflow) => {
              const saidMap = resolveChampSelectMap({
                gameflow: gameflow ?? currentGameflow,
                isLoading: false,
                queue: currentQueues?.find(({ id }) => {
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
        const version = mapUpdates

        await liveGameflow.refresh().catch(() => {
          // Ignore refresh errors.
        })

        const latest = liveGameflow.said.at(-1) ?? null

        if (isCurrent(latest?.gameId, mapUpdates === version) && runeSuppression(session(), latest)) {
          queryClient.setQueryData(queryKey, latest)
          void queryClient.cancelQueries({ exact: true, queryKey })
        }
      },
      refreshSession: async () => {
        const updates = runeUpdates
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
        if (phase !== runePhase || updates !== runeUpdates || activeId !== startContextId) {
          return
        }

        const currentSession = session()

        if (
          isRunePhaseLocked(latest) ||
          (phase.locked &&
            isLocalPlayer(latest, currentSession && findLocalMember(currentSession)) &&
            live.isStill(readRuneTarget(currentSession, map())))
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

  const aram: ChampSelectAramState = {
    get bench() {
      return derived().benchChampionIds
    },
    get cards() {
      return readQueryData(subsetListQuery) ?? []
    },
    get error() {
      return aramError()
    },
    get isLoading() {
      return isMutating() || subsetListQuery.isLoading
    },
    pickCard,
    swapBench,
  }

  const runeTarget = createMemo(() => {
    return readRuneTarget(session(), map())
  })

  const isModeClear = createMemo(() => {
    const currentQueueId = queueId()
    const modes = gameModes()

    return (
      modes.length < 2 &&
      !modes.some((gameMode) => {
        return contradictsQueue(currentQueueId, gameMode)
      })
    )
  })

  return {
    get actions() {
      return derived().actions
    },
    aram,
    banChampion,
    get bannableChampionIds() {
      return bannableChampionIds()
    },
    get bannedChampions() {
      return derived().bannedChampions
    },
    beginRuneWrite,
    get benchChampionIds() {
      return derived().benchChampionIds
    },
    get champions() {
      return readQueryData(championsQuery) ?? []
    },
    changeSelection,
    context,
    get currentAction() {
      return derived().currentAction
    },
    get dataError() {
      return championsQuery.error || spellsQuery.error || sessionQuery.error ? 'errors.generic' : null
    },
    get enemyTeam() {
      return derived().enemyTeam
    },
    get error() {
      return error()
    },
    get gameMode() {
      return game.gameMode
    },
    get isAram() {
      return game.isAram
    },
    get isArena() {
      return game.isArena
    },
    get isLoading() {
      return sessionQuery.isLoading || championsQuery.isLoading
    },
    get isModeClear() {
      return isModeClear()
    },
    get isMyTurn() {
      return derived().isMyTurn
    },
    get localPlayerCellId() {
      return derived().localPlayerCellId
    },
    lockInChampion,
    get mode() {
      return map().mode
    },
    get phase() {
      return derived().phase
    },
    get pickableChampionIds() {
      return readQueryData(pickableChampionIdsQuery) ?? []
    },
    get runeTarget() {
      return runeTarget()
    },
    selectChampionForTurn,
    get selectedChampion() {
      return selectedChampion()
    },
    selection,
    get session() {
      return session()
    },
    get subteamSize() {
      return subteamSize()
    },
    get summonerSpells() {
      return localizeSummonerSpells(readQueryData(spellsQuery) ?? [], readQueryData(localizedSpellsQuery))
    },
    swapChampion,
    get team() {
      return derived().team
    },
    get timer() {
      return countdown.remaining
    },
    get trades() {
      return session()?.trades ?? []
    },
    get wardSkins() {
      return readQueryData(wardSkinsQuery) ?? []
    },
    watchRuneTarget,
  }
}
