import { render, Show } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'

import { LcuPaths, type LcuResult, MobileOpcode } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, expect, vi } from 'vitest'

import { COMPANION_SELECTION_PATH } from '@/core/lcu/queries'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { resetNavigationForTest, useNavigationStore } from '@/core/navigation'
import { LcuTransport } from '@/core/relay/lcu-transport'
import { type RelayClient, RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useAccountStore } from '@/core/state/account-store'
import { createInitialRelayStoreState, useRelayStore } from '@/core/state/relay-store'
import { i18n } from '@/i18n'
import { ChampSelectScreen } from '@/screens/champ-select/champ-select-screen'
import { SIM_COSMETICS } from '@/sim/sim-cosmetics'
import { SimWorld } from '@/sim/sim-world'

export const ARAM = 450
export const ARENA = 1700
export const DRAFT = 400
// A queue of Summoner's Rift players on a map of its own, neither ARAM nor Arena
export const OTHER_MAP = 1900
export const SHEET = '[role="dialog"]'
export const RADIO = '[role="radio"], input[type="radio"]'
export const SAVE = `PATCH ${LcuPaths.loadouts.loadout('sim-loadout')}`
export const TAKE = `PUT ${COMPANION_SELECTION_PATH}`

const CHAMPIONS = Array.from({ length: 60 }, (_, index) => {
  return { freeToPlay: true, id: index + 1, name: `Champ ${index + 1}`, ownership: { owned: true } }
})

export const SPELLS = [
  { gameModes: ['ARAM'], id: 4, name: 'Flash', summonerLevel: 7 },
  { gameModes: ['ARAM'], id: 7, name: 'Heal', summonerLevel: 1 },
]

export const captures = {
  ...SIM_COSMETICS,
  [LcuPaths.champions.queueChampionsMinimal(42, ARAM)]: { content: CHAMPIONS, status: 200 },
  [LcuPaths.gameQueues.queues]: {
    content: [
      { gameMode: 'ARAM', id: ARAM, mapId: 12, numPlayersPerTeam: 5, pickMode: 'AllRandomPickStrategy' },
      { gameMode: 'CHERRY', id: ARENA, mapId: 30, numPlayersPerTeam: 16, pickMode: 'SimulPickStrategy' },
      { gameMode: 'CLASSIC', id: DRAFT, mapId: 11, numPlayersPerTeam: 5, pickMode: 'TeamBuilderDraftPickStrategy' },
      { gameMode: 'URF', id: OTHER_MAP, mapId: 22, numPlayersPerTeam: 5, pickMode: 'TeamBuilderDraftPickStrategy' },
    ].map((queue) => {
      return { category: 'PvP', description: '', queueAvailability: 'Available', ...queue }
    }),
    status: 200,
  },
  [LcuPaths.summoner.currentSummoner]: { content: { gameName: 'Local', puuid: 'sim-me', summonerId: 42 }, status: 200 },
}

export interface ChampSelectCosmeticsHarness {
  disposeScreen: () => void
  readonly emitTransportUpdate: ((path: string, content: unknown, status?: number) => void) | null
  freeze: (path: string) => void
  readonly holds: Map<string, Promise<void>>
  leaveSelection: () => void
  notifyReconnect: () => Promise<void>
  open: (target: 'ban' | 'finalization' | 'pick', queueId: number) => Promise<void>
  readonly queryClient: QueryClient
  readonly reads: Map<string, number>
  readSession: () => Record<string, unknown>
  readSlot: (slot: string) => unknown
  reconnect: () => Promise<void>
  readonly replies: Map<string, LcuResult>
  say: (path: string, content: unknown, status?: number) => Promise<void>
  setActiveTransport: (transport: LcuTransport) => void
  readonly world: SimWorld
  readonly writes: { body: unknown; path: string }[]
}

class SimTransport extends LcuTransport {
  override cancelPending(): void {
    // Keep in-flight reads alive so tests can release late responses after reconnects.
  }
}

export async function settle(ms = 60): Promise<void> {
  flush()
  await vi.advanceTimersByTimeAsync(ms)
  flush()
}

// Defer observer UI notifications across an async window so the test can deliver a blocked update
// Followed by a stale response before the component tree renders the intermediate state.
export async function beforeRender(callback: () => Promise<void>): Promise<void> {
  const queued: (() => void)[] = []

  notifyManager.setScheduler((notify) => {
    queued.push(notify)
  })

  try {
    await callback()
  } finally {
    notifyManager.setScheduler((notify) => {
      notify()
    })

    for (const notify of queued) {
      notify()
    }

    flush()
  }
}

function Screen() {
  useLcuCacheClear()

  const nav = useNavigationStore()

  return (
    <Show fallback={<main>Lobby</main>} when={nav.screen.screen === 'champ-select'}>
      <ChampSelectScreen />
    </Show>
  )
}

function readElementLabel(element: HTMLElement): string | null {
  const ariaLabel = element.getAttribute('aria-label')

  if (ariaLabel !== null) {
    return ariaLabel
  }

  if (element instanceof HTMLInputElement && element.labels && element.labels.length > 0) {
    return element.labels[0]?.textContent ?? null
  }

  const labelledBy = element.getAttribute('aria-labelledby')

  if (labelledBy) {
    const labelText = labelledBy
      .split(/\s+/)
      .map((id) => {
        return document.getElementById(id)?.textContent ?? ''
      })
      .join(' ')
      .trim()

    if (labelText.length > 0) {
      return labelText
    }
  }

  return element.closest('label')?.textContent ?? element.textContent
}

export function find(name: string, selector = `button, [role="tab"], ${RADIO}`): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(selector)].findLast((element) => {
    return readElementLabel(element) === name && element.closest('[inert]') === null
  })
}

export async function click(name: string, selector?: string): Promise<void> {
  const element = find(name, selector)

  if (!element || element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true') {
    throw new Error(`Nothing to click: ${name}`)
  }

  element.click()
  flush()
  await settle()
}

export function isDisabled(name: string, selector?: string): boolean | undefined {
  const element = find(name, selector)

  if (!element) {
    return undefined
  }

  return element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true'
}

export function isChecked(name: string, selector?: string): boolean | undefined {
  const element = find(name, selector)

  if (!element) {
    return undefined
  }

  return element instanceof HTMLInputElement ? element.checked : element.getAttribute('aria-checked') === 'true'
}

export function readTabs(): (string | null)[] {
  return [...([...document.querySelectorAll('[role="tablist"]')].at(-1)?.querySelectorAll('[role="tab"]') ?? [])].map((tab) => {
    return tab.textContent
  })
}

export function readText(): string {
  return document.body.textContent ?? ''
}

export function pickLabel(button: HTMLButtonElement): string | null {
  return button.getAttribute('aria-label')
}

export function pickButtons(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="tabpanel"]:not([hidden]) button[aria-label]')]
}

export function readArt(button: HTMLElement | undefined): HTMLImageElement {
  const image = button?.querySelector('img')

  if (!image) {
    throw new Error('Expected art in the button')
  }

  return image
}

export async function pickEmote(slot: string, emote: string): Promise<void> {
  const button = [...document.querySelectorAll<HTMLElement>('button')].find((each) => {
    return each.getAttribute('aria-label')?.startsWith(`${slot}: `)
  })

  button?.click()
  flush()

  await settle()
  await click(emote, `${SHEET} button, ${SHEET} input[type="radio"], ${SHEET} [role="radio"]`)
  await click('Confirm', '[role="dialog"] button')
  await settle(400)
}

export async function loseConnection(): Promise<void> {
  useRelayStore.setState({ status: 'lost' })
  flush()

  expect(useAccountStore.getState().puuid).toBeUndefined()
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
}

// The champions a ban is picked from, which don't come from the client
function serveChampions(): void {
  vi.stubGlobal('fetch', async (input: Request | string | URL) => {
    const url = input instanceof Request ? input.url : String(input)
    const champions = CHAMPIONS.map(({ id, name }) => {
      const image = { full: `${id}.png`, group: 'champion', h: 48, sprite: 'sprite.png', w: 48, x: 0, y: 0 }

      return [name, { id: name, image, key: String(id), name, partype: 'None', stats: {}, tags: [], title: 'Synthetic' }]
    })

    return url.endsWith('/versions.json') ? Response.json(['1.0.0']) : Response.json({ data: Object.fromEntries(champions) })
  })
}

export function setupChampSelectCosmeticsHarness(): ChampSelectCosmeticsHarness {
  let dispose: (() => void) | null = null
  let queryClient: QueryClient | null = null
  let world: SimWorld | null = null
  let writes: { body: unknown; path: string }[] = []
  let reads = new Map<string, number>()
  // What a path answers instead of the simulator
  let replies = new Map<string, LcuResult>()
  let holds = new Map<string, Promise<void>>()
  let activeTransport: LcuTransport | null = null
  let emitTransportUpdate: ((path: string, content: unknown, status?: number) => void) | null = null
  let emitTransportOpen: (() => void) | null = null
  let stopWorldEvents: (() => void) | null = null
  let leaveSelectionFn: (() => void) | null = null

  function requireWorld(): SimWorld {
    if (!world) {
      throw new Error('SimWorld is not initialized')
    }

    return world
  }

  function requireQueryClient(): QueryClient {
    if (!queryClient) {
      throw new Error('QueryClient is not initialized')
    }

    return queryClient
  }

  function createSimTransport(): {
    emitOpen: () => void
    emitUpdate: (path: string, content: unknown, status?: number) => void
    transport: LcuTransport
  } {
    const dataListeners = new Set<(payload: string) => void>()
    const openListeners = new Set<() => void>()

    function receive(payload: string): void {
      for (const listener of dataListeners) {
        listener(payload)
      }
    }

    const client = {
      isConnected: true,
      onClose: () => {
        return () => {}
      },
      onData: (listener: (payload: string) => void) => {
        dataListeners.add(listener)

        return () => {
          dataListeners.delete(listener)
        }
      },
      onOpen: (listener: () => void) => {
        openListeners.add(listener)

        return () => {
          openListeners.delete(listener)
        }
      },
      send: async (payload: string, isWanted?: () => boolean): Promise<void> => {
        const frame: unknown = JSON.parse(payload)

        if (!Array.isArray(frame)) {
          return
        }

        const [opcode, id, path, method, body]: unknown[] = frame

        if (
          opcode !== MobileOpcode.REQUEST ||
          typeof id !== 'number' ||
          typeof path !== 'string' ||
          typeof method !== 'string'
        ) {
          return
        }

        const key = `${method} ${path}`

        if (method === 'GET') {
          reads.set(path, (reads.get(path) ?? 0) + 1)
        } else {
          const pending = holds.get(`SEND ${key}`)

          if (pending) {
            await pending

            if (isWanted?.() === false) {
              return
            }
          }

          writes.push({ body, path: key })
        }

        const answer = replies.get(path) ?? replies.get(key) ?? requireWorld().request(method, path, body)

        await holds.get(key)
        receive(JSON.stringify([MobileOpcode.RESPONSE, id, answer.status, answer.content]))
      },
    }

    const simTransport = new SimTransport(client)

    stopWorldEvents?.()

    stopWorldEvents = requireWorld().onEvent((event) => {
      receive(JSON.stringify([MobileOpcode.UPDATE, event.path, event.status, event.content]))
    })

    return {
      emitOpen: () => {
        for (const listener of openListeners) {
          listener()
        }
      },
      emitUpdate: (path: string, content: unknown, status = 200) => {
        receive(JSON.stringify([MobileOpcode.UPDATE, path, status, content]))
      },
      transport: simTransport,
    }
  }

  async function open(target: 'ban' | 'finalization' | 'pick', queueId: number): Promise<void> {
    requireWorld().jumpToChampSelect(target, queueId)
    resetNavigationForTest({ screen: { screen: 'champ-select' } })

    leaveSelectionFn = () => {
      useNavigationStore.getState().pushScreen({ screen: 'lobby' }, { transition: false })
      flush()
    }

    const container = document.createElement('div')

    document.body.append(container)
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    const activeClient = queryClient
    const [client] = createSignal<RelayClient | null>(null)
    const [state] = createSignal(RelayClientState.CONNECTED)
    const [transport] = createSignal<LcuTransport | null>(activeTransport)

    dispose = render(() => {
      return (
        <QueryClientProvider client={activeClient}>
          <RelayClientContext value={{ client, state, transport }}>
            <ToastProvider closeLabel="Close">
              <Screen />
            </ToastProvider>
          </RelayClientContext>
        </QueryClientProvider>
      )
    }, container)

    flush()
    await settle(150)
  }

  function readSlot(slot: string): unknown {
    const { content } = requireWorld().request('GET', LcuPaths.loadouts.account)

    return Array.isArray(content) ? Reflect.get(content[0].loadout, slot).itemId : null
  }

  // An update of the client, whatever the simulator has
  async function say(path: string, content: unknown, status = 200): Promise<void> {
    emitTransportUpdate?.(path, content, status)
    flush()
    await settle()
  }

  async function notifyReconnect(): Promise<void> {
    emitTransportOpen?.()
    flush()
  }

  async function reconnect(): Promise<void> {
    const path = LcuPaths.champSelect.session
    const before = reads.get(path) ?? 0
    const sent = writes.length
    const session = Promise.withResolvers<void>()

    holds.set(`GET ${path}`, session.promise)
    // Opening notifies the transport synchronously. The store effect then triggers useLcuCacheClear.
    await notifyReconnect()
    expect(useRelayStore.getState().status).toBe('lost')
    expect(reads.get(path)).toBe(before)

    useRelayStore.setState({ status: 'connected' })
    flush()

    expect(reads.get(path)).toBeGreaterThan(before)
    expect(find('Save')).toBeUndefined()
    expect(isDisabled('Confirm')).toBe(true)
    expect(find('Left: Sim Emote 05')).toBeUndefined()
    expect(find('Sim Dragon')).toBeUndefined()
    expect(writes).toHaveLength(sent)
    holds.delete(`GET ${path}`)
    session.resolve()
    await settle()
    expect(find('Save')).toBeUndefined()
    expect(writes).toHaveLength(sent)
  }

  // What a path answers now goes on being its answer, whatever changes after
  function freeze(path: string): void {
    replies.set(path, structuredClone(requireWorld().request('GET', path)))
  }

  function readSession(): Record<string, unknown> {
    return Object(requireWorld().request('GET', LcuPaths.champSelect.session).content)
  }

  function disposeScreen(): void {
    dispose?.()
    dispose = null
    flush()
  }

  function leaveSelection(): void {
    leaveSelectionFn?.()
  }

  function setActiveTransport(transport: LcuTransport): void {
    activeTransport?.close()
    activeTransport = transport
  }

  beforeEach(async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    serveChampions()
    await i18n.changeLanguage('en')
    vi.useFakeTimers()
    useRelayStore.setState({ ...createInitialRelayStoreState(), status: 'connected' })
    useAccountStore.setState({ puuid: undefined })
    resetNavigationForTest({ screen: { screen: 'champ-select' } })

    dispose = null
    queryClient = null
    leaveSelectionFn = null

    world = new SimWorld({
      captures,
      random: () => {
        return 0.5
      },
    })

    writes = []
    reads = new Map()
    replies = new Map()
    holds = new Map()

    const sim = createSimTransport()

    activeTransport = sim.transport
    emitTransportUpdate = sim.emitUpdate
    emitTransportOpen = sim.emitOpen
  })

  afterEach(async () => {
    dispose?.()
    dispose = null
    flush()
    activeTransport?.close()
    activeTransport = null
    emitTransportUpdate = null
    emitTransportOpen = null
    stopWorldEvents?.()
    stopWorldEvents = null
    world?.dispose()
    world = null

    // If a test failed mid-mutation, wait for its Solid 2 action transition to settle so it does not affect the next test.
    if (queryClient && queryClient.isMutating() > 0) {
      if (vi.isFakeTimers()) {
        for (let elapsed = 0; queryClient.isMutating() > 0 && elapsed < 1000; elapsed += 25) {
          await vi.advanceTimersByTimeAsync(25)
        }
      } else {
        const deadline = Date.now() + 1000

        while (queryClient.isMutating() > 0 && Date.now() < deadline) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 25)
          })
        }
      }

      flush()
    }

    queryClient = null
    leaveSelectionFn = null
    document.body.replaceChildren()

    if (vi.isFakeTimers()) {
      // Drain jsdom's 16.67ms RenderingScheduler timer so its handle resets to null before fake timers are torn down.
      vi.advanceTimersByTime(20)
    }

    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  return {
    disposeScreen,
    get emitTransportUpdate() {
      return emitTransportUpdate
    },
    freeze,
    get holds() {
      return holds
    },
    leaveSelection,
    notifyReconnect,
    open,
    get queryClient() {
      return requireQueryClient()
    },
    readSession,
    readSlot,
    get reads() {
      return reads
    },
    reconnect,
    get replies() {
      return replies
    },
    say,
    setActiveTransport,
    get world() {
      return requireWorld()
    },
    get writes() {
      return writes
    },
  }
}
