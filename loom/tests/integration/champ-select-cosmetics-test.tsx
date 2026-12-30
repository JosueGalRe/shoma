import { render, Show } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'

import { LcuPaths, type LcuResult, MobileOpcode } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  champSelectSessionDescriptor,
  COMPANION_SELECTION_PATH,
  companionInventoryDescriptor,
  companionPickerDescriptor,
  disabledCompanionsDescriptor,
  emoteButtonDescriptor,
  emoteCatalogDescriptor,
  gameflowSessionDescriptor,
} from '@/core/lcu/queries'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { resetNavigationForTest, useNavigationStore } from '@/core/navigation'
import { LcuTransport, pathToObservePattern } from '@/core/relay/lcu-transport'
import { type RelayClient, RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useAccountStore } from '@/core/state/account-store'
import { createInitialRelayStoreState, useRelayStore } from '@/core/state/relay-store'
import { i18n } from '@/i18n'
import { ChampSelectRouteComponent } from '@/routes/connected/champ-select/-route-component'
import { SIM_COSMETICS, withSimCompanion } from '@/sim/sim-cosmetics'
import { SimWorld } from '@/sim/sim-world'

const ARAM = 450
const ARENA = 1700
const DRAFT = 400
// A queue of Summoner's Rift players on a map of its own, neither ARAM nor Arena
const OTHER_MAP = 1900
const SHEET = '[role="dialog"]'
const RADIO = '[role="radio"], input[type="radio"]'
const SAVE = `PATCH ${LcuPaths.loadouts.loadout('sim-loadout')}`
const TAKE = `PUT ${COMPANION_SELECTION_PATH}`
const CHAMPIONS = Array.from({ length: 60 }, (_, index) => {
  return { freeToPlay: true, id: index + 1, name: `Champ ${index + 1}`, ownership: { owned: true } }
})
const SPELLS = [
  { gameModes: ['ARAM'], id: 4, name: 'Flash', summonerLevel: 7 },
  { gameModes: ['ARAM'], id: 7, name: 'Heal', summonerLevel: 1 },
]

const captures = {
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

let dispose: (() => void) | null = null
let queryClient: QueryClient
let world: SimWorld
let writes: { body: unknown; path: string }[]
let reads: Map<string, number>
// What a path answers instead of the simulator
let replies: Map<string, LcuResult>
let holds: Map<string, Promise<void>>
let activeTransport: LcuTransport | null = null
let emitTransportUpdate: ((path: string, content: unknown, status?: number) => void) | null = null
let emitTransportOpen: (() => void) | null = null
let stopWorldEvents: (() => void) | null = null

class SimTransport extends LcuTransport {
  override cancelPending(): void {
    // Keep in-flight reads alive so tests can release late responses after reconnects.
  }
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

      if (opcode !== MobileOpcode.REQUEST || typeof id !== 'number' || typeof path !== 'string' || typeof method !== 'string') {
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

      const answer = replies.get(path) ?? replies.get(key) ?? world.request(method, path, body)

      await holds.get(key)
      receive(JSON.stringify([MobileOpcode.RESPONSE, id, answer.status, answer.content]))
    },
  }

  const simTransport = new SimTransport(client)

  stopWorldEvents?.()

  stopWorldEvents = world.onEvent((event) => {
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

async function settle(ms = 60): Promise<void> {
  flush()

  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

  flush()
}

// Defer observer UI notifications across an async window so the test can deliver a blocked update
// Followed by a stale response before the component tree renders the intermediate state.
async function beforeRender(callback: () => Promise<void>): Promise<void> {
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
      <ChampSelectRouteComponent />
    </Show>
  )
}

let leaveSelection: () => void

async function open(target: 'ban' | 'finalization' | 'pick', queueId: number): Promise<void> {
  world.jumpToChampSelect(target, queueId)
  resetNavigationForTest({ screen: { screen: 'champ-select' } })

  leaveSelection = () => {
    useNavigationStore.getState().pushScreen({ screen: 'lobby' }, { transition: false })
    flush()
  }

  const container = document.createElement('div')

  document.body.append(container)
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  const [client] = createSignal<RelayClient | null>(null)
  const [state] = createSignal(RelayClientState.CONNECTED)
  const [transport] = createSignal<LcuTransport | null>(activeTransport)

  dispose = render(() => {
    return (
      <QueryClientProvider client={queryClient}>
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

function find(name: string, selector = `button, [role="tab"], ${RADIO}`): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(selector)].findLast((element) => {
    return readElementLabel(element) === name && element.closest('[inert]') === null
  })
}

async function click(name: string, selector?: string): Promise<void> {
  const element = find(name, selector)

  if (!element || element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true') {
    throw new Error(`Nothing to click: ${name}`)
  }

  element.click()
  flush()
  await settle()
}

function isDisabled(name: string, selector?: string): boolean | undefined {
  const element = find(name, selector)

  if (!element) {
    return undefined
  }

  return element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true'
}

function isChecked(name: string, selector?: string): boolean | undefined {
  const element = find(name, selector)

  if (!element) {
    return undefined
  }

  return element instanceof HTMLInputElement ? element.checked : element.getAttribute('aria-checked') === 'true'
}

function readTabs(): (string | null)[] {
  return [...([...document.querySelectorAll('[role="tablist"]')].at(-1)?.querySelectorAll('[role="tab"]') ?? [])].map((tab) => {
    return tab.textContent
  })
}

function readText(): string {
  return document.body.textContent ?? ''
}

function readSlot(slot: string): unknown {
  const { content } = world.request('GET', LcuPaths.loadouts.account)

  return Array.isArray(content) ? Reflect.get(content[0].loadout, slot).itemId : null
}

async function pickEmote(slot: string, emote: string): Promise<void> {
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

async function loseConnection(): Promise<void> {
  useRelayStore.setState({ status: 'lost' })
  flush()

  expect(useAccountStore.getState().puuid).toBeUndefined()
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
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
  replies.set(path, structuredClone(world.request('GET', path)))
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

function readSession(): Record<string, unknown> {
  return Object(world.request('GET', LcuPaths.champSelect.session).content)
}

beforeEach(async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  serveChampions()
  await i18n.changeLanguage('en')
  useRelayStore.setState({ ...createInitialRelayStoreState(), status: 'connected' })
  useAccountStore.setState({ puuid: undefined })
  resetNavigationForTest({ screen: { screen: 'champ-select' } })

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
  world.dispose()

  // If a test failed mid-mutation, wait for its Solid 2 action transition to settle so it does not affect the next test.
  if (queryClient?.isMutating() > 0) {
    const deadline = Date.now() + 1000

    while (queryClient.isMutating() > 0 && Date.now() < deadline) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 25)
      })
    }

    flush()
  }

  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the sections of each mode', () => {
  test('Mayhem never offers runes while the map is pending, including from Picks', async () => {
    const map = Promise.withResolvers<void>()
    const seen: string[] = []
    const observer = new MutationObserver(() => {
      if (readTabs().includes('Rune')) {
        seen.push('Rune')
      }
    })

    holds.set(`GET ${gameflowSessionDescriptor.path}`, map.promise)
    observer.observe(document.body, { childList: true, subtree: true })

    try {
      await open('finalization', 2400)
      expect(readSession()).toMatchObject({ queueId: 2400 })
      expect(seen).toEqual([])
      expect(readTabs()).toContain('Spell')

      const session = readSession()
      const team = Array.isArray(session.myTeam) ? session.myTeam : []

      await say(LcuPaths.champSelect.session, {
        ...session,
        myTeam: team.map((member) => {
          return member.cellId === session.localPlayerCellId ? { ...member, spell1Id: 7, spell2Id: 4 } : member
        }),
      })

      await click('Picks', '[role="tab"]')
      expect(pickButtons().map(pickLabel)).not.toContain('Rune')
      expect(isDisabled('Next')).toBe(true)
      await click('Spell 1')
      expect(find('Spell', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    } finally {
      observer.disconnect()
      holds.clear()
      map.resolve()
      await settle()
    }

    expect(readTabs()).not.toContain('Rune')
    expect(writes).toEqual([])
  })

  test("ARAM has companions where others have wards, and emotes, without asking for the store's catalog", async () => {
    await open('finalization', ARAM)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Tacticians', 'Emotes'])
    expect(reads.get(emoteCatalogDescriptor.path)).toBeUndefined()
  })

  test('Arena has emotes, and neither companions nor wards', async () => {
    await open('pick', ARENA)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Emotes'])
    expect(reads.get(companionInventoryDescriptor.path)).toBeUndefined()
  })

  test('the draft stays as it was, and asks for none of it', async () => {
    await open('pick', DRAFT)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Wards'])
    expect(find('Abilities')).toBeUndefined()
    expect(reads.get(emoteButtonDescriptor.path)).toBeUndefined()
    expect(reads.get(companionPickerDescriptor.path)).toBeUndefined()
  })

  test('what the client turned off is not there', async () => {
    replies.set(emoteButtonDescriptor.path, { content: false, status: 200 })
    replies.set(companionPickerDescriptor.path, { content: null, status: 404 })
    await open('finalization', ARAM)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune'])
  })
})

function playIn(gameMode: string, id = ARAM) {
  return {
    content: { gameData: { gameId: 0, queue: { gameMode, id, mapId: 12 } }, map: { id: 12 }, phase: 'ChampSelect' },
    status: 200,
  }
}

describe('the mode', () => {
  test('of a queue on a map of its own keeps the wards it had', async () => {
    await open('pick', OTHER_MAP)

    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Wards'])
  })

  test("is the game's own without the queues", async () => {
    replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    replies.set(gameflowSessionDescriptor.path, playIn('ARAM'))
    await open('finalization', ARAM)

    expect(readTabs()).toContain('Tacticians')
  })

  test("is not another queue's", async () => {
    replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    replies.set(gameflowSessionDescriptor.path, playIn('ARAM', 2400))
    await open('finalization', ARAM)

    expect(readTabs()).not.toContain('Tacticians')
  })

  test('saves nothing while the queues and the game say different ones', async () => {
    replies.set(gameflowSessionDescriptor.path, playIn('CHERRY'))
    await open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    await click('Sim Wolf')
    expect(isDisabled('Confirm')).toBe(true)
    expect(readText()).toContain('We could not tell which mode this is')

    await say(gameflowSessionDescriptor.path, playIn('ARAM').content)
    expect(isDisabled('Confirm')).toBe(false)
  })

  test("of the game against the queue's known one leaves tacticians out of Arena, and saves nothing", async () => {
    replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    replies.set(gameflowSessionDescriptor.path, playIn('ARAM', ARENA))
    await open('pick', ARENA)
    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Emotes'])

    await click('Champ 7')
    await click('Lock in')
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    expect(isDisabled('Confirm')).toBe(true)
    expect(readText()).toContain('We could not tell which mode this is')

    await say(gameflowSessionDescriptor.path, playIn('CHERRY', ARENA).content)
    expect(isDisabled('Confirm')).toBe(false)
  })

  test('that comes late takes away the spells picked for another', async () => {
    const both = ['CLASSIC', 'CHERRY']
    const spells = [
      { gameModes: ['CLASSIC'], id: 11, name: 'Smite' },
      { gameModes: ['CLASSIC'], id: 12, name: 'Teleport' },
      { gameModes: both, id: 4, name: 'Flash' },
      { gameModes: both, id: 7, name: 'Heal' },
    ]
    const send = async () => {
      await click('Confirm')

      return writes.splice(0)
    }

    async function pair(first: string, second: string) {
      const selectedTiles = [...document.querySelectorAll<HTMLElement>('[role="group"] button[aria-pressed="true"]')]

      for (const tile of selectedTiles) {
        await click(tile.textContent ?? '')
      }

      await click(first)
      await click(second)
    }

    replies.set(LcuPaths.assetServing.summonerSpells, { content: spells, status: 200 })
    replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    replies.set(gameflowSessionDescriptor.path, playIn('CLASSIC', OTHER_MAP))
    await open('finalization', OTHER_MAP)
    await click('Spell', '[role="tab"]')
    await pair('Smite', 'Flash')
    expect(isDisabled('Confirm')).toBe(false)

    await say(gameflowSessionDescriptor.path, playIn('CHERRY', OTHER_MAP).content)
    expect(find('Smite')).toBeUndefined()
    expect(find('Flash')?.getAttribute('aria-pressed')).toBe('true')
    expect(readText()).toContain('1 out of 2')
    expect(isDisabled('Confirm')).toBe(true)

    // The one that stays with another of this mode, on its keys
    await click('Heal')
    expect(await send()).toMatchObject([{ body: { spell1Id: 7, spell2Id: 4 } }])
  })

  test('that comes late leaves the spells it has too', async () => {
    replies.set(LcuPaths.assetServing.summonerSpells, {
      content: [4, 7].map((id) => {
        return { gameModes: ['CLASSIC', 'CHERRY'], id, name: `Spell ${id}` }
      }),
      status: 200,
    })

    replies.set(LcuPaths.gameQueues.queues, { content: null, status: 500 })
    replies.set(gameflowSessionDescriptor.path, playIn('CLASSIC', OTHER_MAP))
    await open('finalization', OTHER_MAP)
    await click('Spell', '[role="tab"]')

    for (const name of ['Spell 4', 'Spell 7']) {
      if (find(name)?.getAttribute('aria-pressed') !== 'true') {
        await click(name)
      }
    }

    await say(gameflowSessionDescriptor.path, playIn('CHERRY', OTHER_MAP).content)
    expect(isDisabled('Confirm')).toBe(false)
    await click('Confirm')
    expect(writes).toHaveLength(1)
  })
})

describe('without a say in the loadout', () => {
  const tacticians = 'Tacticians'
  const emotes = 'Emotes'

  function offered() {
    return readTabs().filter((tab) => {
      return tab === tacticians || tab === emotes
    })
  }

  test.each([[undefined], [false]])('who spectates has no editors, with isSpectating %s', async (isSpectating) => {
    world.jumpToChampSelect('finalization', ARAM)

    replies.set(LcuPaths.champSelect.session, {
      content: { ...readSession(), isSpectating, localPlayerCellId: -1 },
      status: 200,
    })

    await open('finalization', ARAM)

    expect(offered()).toEqual([])
  })

  test("nor has the player while ARAM's cards are picked, and has them after", async () => {
    world.jumpToChampSelect('finalization', ARAM)

    const session = readSession()
    const cards = { ...session, allowSubsetChampionPicks: true, timer: { ...Object(session.timer), phase: 'BAN_PICK' } }

    replies.set(LcuPaths.champSelect.session, { content: cards, status: 200 })
    await open('finalization', ARAM)
    expect(offered()).toEqual([])

    replies.clear()
    await say(LcuPaths.champSelect.session, session)
    expect(offered()).toEqual(['Tacticians', 'Emotes'])
  })
})

describe('abilities', () => {
  test("show each one's from Picks, and write nothing", async () => {
    await open('finalization', ARAM)
    await click('Picks', '[role="tab"]')
    await click('Abilities')

    const keys = [...document.querySelectorAll('[role="dialog"] button[aria-pressed]')].map((tile) => {
      return tile.getAttribute('aria-label')?.split(':')[0]
    })

    expect(keys).toEqual(['Passive', 'Q', 'W', 'E', 'R'])

    const spell = [...document.querySelectorAll('[role="dialog"] button')].find((tile) => {
      return tile.getAttribute('aria-label')?.startsWith('E: ')
    })

    await click(spell?.getAttribute('aria-label') ?? '', '[role="dialog"] button')
    expect(document.querySelector('[role="dialog"] h3')?.textContent).toMatch(/ E$/)
    expect(find('Save', '[role="dialog"] button')).toBeUndefined()
    expect(writes).toEqual([])
  })

  test('of a champion to pick in Arena neither hover, pick nor ban it again', async () => {
    await open('pick', ARENA)
    expect(isDisabled('Abilities')).toBe(true)

    await click('Champ 7')

    // The tap is what hovers it
    const hovers = writes.length

    expect(hovers).toBe(1)
    await click('Abilities')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Champ 7')
    await click('Close', '[role="dialog"] button')
    expect(writes).toHaveLength(hovers)
  })

  test('of a champion to ban write nothing, and leave the ban to its button', async () => {
    world.jumpToChampSelect('pick', ARENA)

    const { content } = world.request('GET', LcuPaths.champSelect.session)
    const session = Object(content)
    const { localPlayerCellId } = session

    // The simulator's Arena has no bans
    replies.set(LcuPaths.champSelect.session, {
      content: {
        ...session,
        actions: [
          [
            {
              actorCellId: localPlayerCellId,
              championId: 7,
              completed: false,
              id: 1,
              isAllyAction: true,
              isInProgress: true,
              type: 'ban',
            },
          ],
        ],
      },
      status: 200,
    })

    await open('pick', ARENA)
    expect(readText()).toMatch(/ban/i)
    await click('Abilities')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Champ 7')
    await click('Close', '[role="dialog"] button')
    await settle(400)
    expect(writes).toEqual([])

    await click('Confirm')

    expect(
      writes.map(({ path }) => {
        return path
      }),
    ).toEqual([expect.stringContaining('/session/actions/1')])
  })

  test('of any champion can be looked at with nothing to ban yet, and choose nothing', async () => {
    world.jumpToChampSelect('pick', ARENA)

    const session = readSession()
    const action = { completed: false, id: 1, isAllyAction: true, isInProgress: true, type: 'ban' }

    replies.set(LcuPaths.champSelect.session, {
      content: { ...session, actions: [[{ ...action, actorCellId: session.localPlayerCellId, championId: 0 }]] },
      status: 200,
    })

    await open('pick', ARENA)
    expect(isDisabled('Abilities')).toBe(true)

    const info = find('Abilities of Champ 7')

    expect(info?.closest('[aria-pressed]')).toBeNull()
    info?.focus()
    await click('Abilities of Champ 7')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Champ 7')
    await click('Close', '[role="dialog"] button')
    await settle(400)
    expect(document.activeElement).toBe(info)
    expect(writes).toEqual([])
    expect(find('Champ 7')?.getAttribute('aria-pressed')).toBe('false')
    expect(isDisabled('Confirm')).toBe(true)

    // The tile itself still chooses, and CONFIRM bans
    await click('Champ 9')
    expect(writes).toHaveLength(1)
    expect(writes[0]?.body).toMatchObject({ championId: 9, completed: false })
    await click('Confirm')
    expect(writes[1]?.body).toMatchObject({ championId: 9, completed: true })
  })

  test('of a champion that cannot be picked can be looked at too', async () => {
    replies.set(LcuPaths.champSelect.pickableChampionIds, { content: [9, 10], status: 200 })
    world.jumpToChampSelect('pick', ARENA)

    const session = readSession()
    const action = { completed: false, id: 1, isAllyAction: true, isInProgress: true, type: 'ban' }

    replies.set(LcuPaths.champSelect.bannableChampionIds, { content: [9, 10], status: 200 })

    replies.set(LcuPaths.champSelect.session, {
      content: { ...session, actions: [[{ ...action, actorCellId: session.localPlayerCellId, championId: 0 }]] },
      status: 200,
    })

    await open('pick', ARENA)
    expect(isDisabled('Champ 7')).toBe(true)
    await click('Abilities of Champ 7')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Champ 7')
    expect(writes).toEqual([])
  })

  test('that do not load can be asked for again', async () => {
    await open('pick', ARENA)
    await click('Champ 7')
    replies.set('/lol-game-data/assets/v1/champions/7.json', { content: { id: 8 }, status: 200 })
    await click('Abilities')
    expect(readText()).toContain('The abilities could not be loaded.')

    replies.clear()
    await click('Retry')
    expect(readText()).not.toContain('The abilities could not be loaded.')
  })
})

describe('emotes', () => {
  const tabName = 'Emotes'

  async function openEmotes(queueId = ARAM): Promise<void> {
    await open('finalization', queueId)
    await click(tabName, '[role="tab"]')
  }

  test('are a draft until confirmed, saying what changes in the account', async () => {
    await openEmotes()
    expect(readText()).toContain('4 out of 9')
    expect(isDisabled('Confirm')).toBe(true)

    await pickEmote('Left', 'Sim Emote 05')
    expect(readText()).toContain('5 out of 9')
    expect(writes).toEqual([])

    await click('Confirm')
    expect(readText()).toContain('Left: None → Sim Emote 05')
    expect(readText()).toContain('affect your other games')
    expect(writes).toEqual([])

    await click('Save', '[role="alertdialog"] button')
    await settle(500)

    expect(
      writes.map(({ path }) => {
        return path
      }),
    ).toEqual([SAVE])

    expect(readSlot('EMOTES_WHEEL_LEFT')).toBe(9005)
    // One that isn't in the catalog stays, and so does the repeated one
    expect(readSlot('EMOTES_WHEEL_UPPER')).toBe(8999)
    expect(readSlot('EMOTES_WHEEL_RIGHT')).toBe(9003)
    expect(readText()).toContain('Emotes saved')
    expect(isDisabled('Confirm')).toBe(true)
  })

  test('cancelled write nothing, before or in the dialog', async () => {
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    await click('Confirm')
    await click('Cancel', '[role="alertdialog"] button')
    await settle(400)
    expect(readText()).toContain('5 out of 9')
    await click('Cancel')
    expect(readText()).toContain('4 out of 9')
    expect(writes).toEqual([])
  })

  test('keep their draft through the other sections', async () => {
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    await click('Picks', '[role="tab"]')
    await click('Emotes', '[role="tab"]')

    expect(find('Left: Sim Emote 05')).toBeDefined()
  })

  test('are not offered when only the store has them', async () => {
    await openEmotes()
    await click('Left: None')

    expect(find('Sim Emote 22')).toBeDefined()
    expect(find('Sim Emote 23')).toBeUndefined()
  })

  test('go out once for two taps', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()

    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    await click('Confirm')
    holds.set(SAVE, promise)

    const save = find('Save', '[role="alertdialog"] button')

    save?.click()
    save?.click()
    flush()

    await settle()
    expect(isDisabled('Confirm')).toBe(true)
    expect(isDisabled('Cancel')).toBe(true)
    resolve()
    await settle(500)
    expect(writes).toHaveLength(1)
  })

  test('stay as picked when the client does not take them, and can be sent again', async () => {
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    replies.set(SAVE, { content: null, status: 500 })
    await click('Confirm')
    await click('Save', '[role="alertdialog"] button')
    await settle(1200)
    expect(readText()).toContain('The client did not take the change.')
    expect(find('Left: Sim Emote 05')).toBeDefined()

    replies.clear()
    await click('Confirm')
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(readSlot('EMOTES_WHEEL_LEFT')).toBe(9005)
  })

  test('changed on the PC meanwhile are asked about again', async () => {
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    await click('Confirm')

    world.request('PATCH', LcuPaths.loadouts.loadout('sim-loadout'), { loadout: { EMOTES_WHEEL_LEFT: { itemId: 9010 } } })
    flush()

    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(writes).toEqual([])
    expect(readText()).toContain('This was changed on your PC.')

    await click('Confirm')
    expect(readText()).toContain('Left: Sim Emote 10 → Sim Emote 05')
  })

  describe('with an old answer after what the PC changed', () => {
    const ACCOUNT = LcuPaths.loadouts.account
    const dialogButton = '[role="alertdialog"] button'

    async function changeOnPc(slot: string): Promise<void> {
      freeze(ACCOUNT)
      world.request('PATCH', LcuPaths.loadouts.loadout('sim-loadout'), { loadout: { [slot]: { itemId: 9010 } } })
      flush()
    }

    async function save(): Promise<void> {
      await click('Save', dialogButton)
      await settle(500)
    }

    test.each([
      ['another slot', 'EMOTES_ACE', false],
      ['the same slot', 'EMOTES_WHEEL_LEFT', false],
      ['another slot, and a reconnection', 'EMOTES_ACE', true],
    ])('nothing is sent over %s', async (_name, slot, isReconnected) => {
      await openEmotes()
      await pickEmote('Left', 'Sim Emote 05')
      await click('Confirm')
      await changeOnPc(slot)

      if (isReconnected) {
        await loseConnection()
        await reconnect()
        await click('Confirm')
      }

      expect(writes).toEqual([])
      await save()
      expect(writes).toEqual([])
      expect(readText()).toContain('This was changed on your PC.')
      expect(readSlot(slot)).toBe(9010)

      // Nothing goes on its own once the client answers well
      replies.clear()
      await loseConnection()
      await reconnect()
      await settle(500)
      expect(writes).toEqual([])
      expect(find('Left: Sim Emote 05')).toBeDefined()

      await click('Confirm')
      await save()

      expect(writes).toMatchObject([{ path: SAVE }])
      expect(readSlot('EMOTES_WHEEL_LEFT')).toBe(9005)

      if (slot === 'EMOTES_ACE') {
        expect(readSlot('EMOTES_ACE')).toBe(9010)
      }
    })

    test("nothing is sent over a place that isn't on screen by insisting after a reconnection", async () => {
      await openEmotes()
      await pickEmote('Left', 'Sim Emote 05')
      await click('Confirm')
      await changeOnPc('EMOTES_ACE')
      await loseConnection()
      await reconnect()
      await click('Confirm')
      await save()
      expect(writes).toEqual([])
      expect(readText()).toContain('This was changed on your PC.')

      for (let attempt = 1; attempt <= 2; attempt += 1) {
        // From another section and with the dialog left too
        await click('Picks', '[role="tab"]')
        await click('Emotes', '[role="tab"]')
        await click('Confirm')
        await click('Cancel', '[role="alertdialog"] button')
        expect(document.querySelector('[role="alertdialog"]:not([data-closed])')).toBeNull()
        expect(writes).toEqual([])
        await click('Confirm')
        await save()
        expect(writes).toEqual([])
        expect(readText()).toContain('This was changed on your PC.')
      }

      replies.clear()
      await click('Confirm')
      expect(writes).toEqual([])
      await save()
      expect(writes).toMatchObject([{ path: SAVE }])
      expect(readSlot('EMOTES_ACE')).toBe(9010)
      expect(readSlot('EMOTES_WHEEL_LEFT')).toBe(9005)
    })

    test('nothing is sent either from another section, nor when asked again', async () => {
      await openEmotes()
      await pickEmote('Left', 'Sim Emote 05')
      await click('Picks', '[role="tab"]')
      await changeOnPc('EMOTES_ACE')
      await click('Emotes', '[role="tab"]')

      for (let attempt = 1; attempt <= 2; attempt += 1) {
        await click('Confirm')
        await save()
        expect(writes).toEqual([])
        expect(readText()).toContain('This was changed on your PC.')
      }
    })

    test('nothing is sent of an emote the account lost', async () => {
      await openEmotes()
      await pickEmote('Left', 'Sim Emote 05')
      await click('Confirm')

      const { content } = world.request('GET', emoteCatalogDescriptor.path)

      await say(
        emoteCatalogDescriptor.path,
        (Array.isArray(content) ? content : []).filter(({ itemId }) => {
          return itemId !== 9005
        }),
      )

      await save()
      expect(writes).toEqual([])
      expect(readText()).toContain('Something you picked is no longer available.')
    })
  })

  test('that did not come whole cannot be changed', async () => {
    replies.set(LcuPaths.loadouts.account, {
      content: [{ id: 'sim-loadout', loadout: { EMOTES_ACE: { itemId: 1 } } }],
      status: 200,
    })

    await openEmotes()
    expect(readText()).toContain('they cannot be changed safely')
    expect(isDisabled('Confirm')).toBe(true)

    replies.clear()
    await click('Retry')
    expect(readText()).toContain('4 out of 9')
  })

  test('wait to know whose account it is, then can be saved', async () => {
    replies.set(LcuPaths.summoner.currentSummoner, { content: null, status: 500 })
    await openEmotes()
    await pickEmote('Left', 'Sim Emote 05')
    expect(isDisabled('Confirm')).toBe(true)
    expect(readText()).toContain('Checking whose account this is...')

    replies.clear()
    await settle(3300)
    expect(isDisabled('Confirm')).toBe(false)
  })

  test("wait for the player's pick in Arena, where they have reactions too", async () => {
    await open('pick', ARENA)
    await click('Emotes', '[role="tab"]')
    await click('Reactions', '[role="tab"]')

    expect(
      [...document.querySelectorAll('[role="group"] button[aria-label*=": "]')].map((slot) => {
        return slot.getAttribute('aria-label')
      }),
    ).toEqual(['Start: Sim Emote 01', 'First blood: None', 'Ace: None', 'Victory: Sim Emote 02'])

    await pickEmote('Ace', 'Sim Emote 05')
    expect(isDisabled('Confirm')).toBe(true)
    expect(readText()).toContain('once your champion is locked in')

    await click('Champion', '[role="tab"]')
    await click('Champ 7')
    await click('Lock in')
    await click('Emotes', '[role="tab"]')
    await click('Confirm')
    expect(readText()).toContain('Ace: None → Sim Emote 05')
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(readSlot('EMOTES_ACE')).toBe(9005)
    expect(readSlot('EMOTES_VICTORY')).toBe(9002)
  })
})

describe('companions', () => {
  const tabName = 'Tacticians'

  async function openCompanions(): Promise<void> {
    await open('finalization', ARAM)
    await click(tabName, '[role="tab"]')
  }

  test("are the player's own, but those the queue leaves out", async () => {
    await openCompanions()

    expect(find('Sim Dragon')?.getAttribute('aria-pressed')).toBe('true')
    expect(isDisabled('Sim Wolf')).toBe(false)
    expect(isDisabled('Sim Bear')).toBe(true)
    expect(find('Sim Fox')).toBeUndefined()
    expect(find('Sim Sprite')).toBeUndefined()
  })

  test('are taken once confirmed, and left for none', async () => {
    await openCompanions()
    await click('Sim Wolf')
    await click('Confirm')
    expect(readText()).toContain('Tactician: Sim Dragon, level 2 → Sim Wolf, level 1')
    expect(writes).toEqual([])
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(writes).toEqual([{ body: 121, path: TAKE }])

    await click('None', RADIO)
    await click('Confirm')
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(writes[1]).toEqual({ body: undefined, path: `DELETE ${COMPANION_SELECTION_PATH}` })
  })

  test('have the levels the player owns in their info', async () => {
    await openCompanions()
    await click('About Sim Dragon')
    expect(find('Level 3', `${SHEET} input[type="radio"], ${SHEET} [role="radio"]`)).toBeUndefined()
    await click('Level 1', `${SHEET} input[type="radio"], ${SHEET} [role="radio"]`)
    await click('Back', '[role="dialog"] button')
    await settle(400)
    await click('Confirm')

    expect(readText()).toContain('Sim Dragon, level 2 → Sim Dragon, level 1')
  })

  test("are not taken once the PC says the level is not the player's, whatever an old answer says", async () => {
    await openCompanions()
    await click('Sim Wolf')
    await click('Confirm')

    const { path } = companionInventoryDescriptor
    const { content } = world.request('GET', path)

    freeze(path)

    await say(
      path,
      JSON.parse(
        JSON.stringify(content, (_key, value) => {
          return value?.itemId === 121 ? { ...value, owned: false } : value
        }),
      ),
    )

    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(writes).toEqual([])
    expect(readText()).toContain('This was changed on your PC.')
  })

  test('are not left when the queue leaves none out too', async () => {
    replies.set(disabledCompanionsDescriptor.path, { content: { [ARAM]: { contentIds: ['NONE_OPTION'] } }, status: 200 })
    await openCompanions()

    expect(isDisabled('None', RADIO)).toBe(true)
    expect(isDisabled('Sim Wolf')).toBe(false)
  })

  test('are not left without knowing what the queue leaves out, until it can be read', async () => {
    replies.set(disabledCompanionsDescriptor.path, { content: null, status: 500 })
    await openCompanions()
    await click('None', RADIO)
    expect(find('Confirm')).toBeUndefined()
    expect(readText()).toContain('We could not check which tacticians this queue allows.')

    replies.clear()
    await click('Retry')
    await click('Confirm')
    await click('Save', '[role="alertdialog"] button')
    await settle(500)
    expect(writes).toEqual([{ body: undefined, path: `DELETE ${COMPANION_SELECTION_PATH}` }])
  })

  test('cannot be taken without knowing what the queue leaves out', async () => {
    replies.set(disabledCompanionsDescriptor.path, { content: null, status: 500 })
    await openCompanions()
    await click('Sim Wolf')
    expect(readText()).toContain('We could not check which tacticians this queue allows.')
    expect(find('Confirm')).toBeUndefined()

    replies.clear()
    await click('Retry')
    expect(isDisabled('Confirm')).toBe(false)
    expect(writes).toEqual([])
  })
})

describe('a draft', () => {
  const OTHER = { gameName: 'Other', puuid: 'sim-other', summonerId: 43 }
  const dialogButton = '[role="alertdialog"] button'

  // The client goes on from here with whatever is set, and tells of it
  async function become(changes: { gameId?: number; owner?: typeof OTHER }): Promise<void> {
    const session = readSession()
    const team = Array.isArray(session.myTeam) ? session.myTeam : []
    const content = {
      ...session,
      ...(changes.gameId === undefined ? {} : { gameId: changes.gameId }),
      myTeam: team.map((member) => {
        return member.cellId === session.localPlayerCellId ? { ...member, ...changes.owner } : member
      }),
    }

    replies.set(LcuPaths.champSelect.session, { content, status: 200 })

    if (changes.gameId !== undefined) {
      const flow = Object(world.request('GET', gameflowSessionDescriptor.path).content)

      replies.set(gameflowSessionDescriptor.path, {
        content: { ...flow, gameData: { ...flow.gameData, gameId: changes.gameId } },
        status: 200,
      })
    }

    if (changes.owner) {
      replies.set(LcuPaths.summoner.currentSummoner, { content: changes.owner, status: 200 })
    }
  }

  const lcuPrefix = 'lcu'

  // As useLcuCacheClear asks for everything again
  async function comeBack(): Promise<void> {
    await notifyReconnect()
    await queryClient.invalidateQueries({ queryKey: [lcuPrefix] })
    flush()
    await settle(100)
  }

  async function reconnectAsOther(): Promise<void> {
    await loseConnection()
    await become({ owner: OTHER })
    await reconnect()
  }

  test.each([
    ['inventory', companionInventoryDescriptor.path, 'Tacticians'],
    ['identity', LcuPaths.summoner.currentSummoner, 'Tacticians'],
    ['catalog', emoteCatalogDescriptor.path, 'Emotes'],
    ['loadout', LcuPaths.loadouts.account, 'Emotes'],
  ])('shows none of the last account while the next %s waits', async (_name, path, tab) => {
    const { promise, resolve } = Promise.withResolvers<void>()

    await open('finalization', ARAM)
    await click(tab, '[role="tab"]')

    await (tab === 'Emotes' ? pickEmote('Left', 'Sim Emote 05') : click('Sim Wolf'))

    replies.set(companionInventoryDescriptor.path, { content: withSimCompanion(111), status: 200 })

    const loadout = structuredClone(world.request('GET', LcuPaths.loadouts.account))

    if (Array.isArray(loadout.content)) {
      loadout.content[0].loadout.EMOTES_WHEEL_CENTER.itemId = 9006
    }

    replies.set(LcuPaths.loadouts.account, loadout)

    const { content } = world.request('GET', emoteCatalogDescriptor.path)
    const catalog = Array.isArray(content) ? content : []

    replies.set(emoteCatalogDescriptor.path, {
      content: catalog.map((emote) => {
        const owned = emote.itemId !== 9005

        return { ...emote, name: `Other ${emote.itemId}`, owned, ownershipType: owned ? 'OWNED' : undefined }
      }),
      status: 200,
    })

    holds.set(`GET ${path}`, promise)
    await reconnectAsOther()
    expect(isDisabled('Confirm')).toBe(true)

    if (tab === 'Emotes') {
      expect(document.querySelector('button[aria-label*="Sim Emote"]')).toBeNull()

      if (path === emoteCatalogDescriptor.path) {
        await click('Left: None')
        expect(find('Sim Emote 05', `${SHEET} button`)).toBeUndefined()
        await click('Back', `${SHEET} button`)
        await settle(400)
      } else {
        expect(document.querySelector('button[aria-label^="Center: "]')).toBeNull()
      }
    } else {
      expect(find('Sim Dragon')).toBeUndefined()
      await click('Picks', '[role="tab"]')
      expect(find('Tactician: Sim Dragon')).toBeUndefined()
    }

    holds.clear()
    resolve()
    await settle(150)
    await click(tab, '[role="tab"]')
    expect(isDisabled('Confirm')).toBe(true)

    if (tab === 'Emotes') {
      expect(find('Center: Other 9006')).toBeDefined()
      await click('Left: None')
      expect(find('Other 9005', `${SHEET} button`)).toBeUndefined()
      expect(find('Other 9006', `${SHEET} button`)).toBeDefined()
    } else {
      expect(find('Sim Turtle')?.getAttribute('aria-pressed')).toBe('true')
      expect(find('Sim Wolf')?.getAttribute('aria-pressed')).toBe('false')
      await click('Picks', '[role="tab"]')
      expect(find('Tactician: Sim Turtle')).toBeDefined()
    }

    expect(writes).toEqual([])
  })

  test.each(['lost', 'refused'])('the next account having the same tactician cannot confirm a write: %s', async (answer) => {
    const { promise, reject } = Promise.withResolvers<void>()

    await open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    await click('Sim Wolf')
    await click('Confirm')

    if (answer === 'lost') {
      holds.set(TAKE, promise)
    }

    replies.set(TAKE, { content: null, status: 409 })

    const before = reads.get(companionInventoryDescriptor.path) ?? 0

    await click('Save', '[role="alertdialog"] button')
    expect(writes).toEqual([{ body: 121, path: TAKE }])

    if (answer === 'refused') {
      // The first check still sees A, unchanged. The next one would see B.
      expect(reads.get(companionInventoryDescriptor.path)).toBeGreaterThanOrEqual(before + 2)
    }

    replies.set(companionInventoryDescriptor.path, { content: withSimCompanion(121), status: 200 })
    await reconnectAsOther()

    if (answer === 'lost') {
      // The request has already left. Only the answer is lost.
      reject(new Error('timeout'))
    }

    await settle(500)

    expect(find('Sim Wolf')?.getAttribute('aria-pressed')).toBe('true')
    expect(readText()).not.toContain('Tactician saved')
    expect(writes).toHaveLength(1)
  })

  const failedReads = ['identity', 'inventory', 'loadout', 'catalog'] as const

  test.each(failedReads)('does not reuse an account after a failed %s', async (failed) => {
    const paths = {
      catalog: emoteCatalogDescriptor.path,
      identity: LcuPaths.summoner.currentSummoner,
      inventory: companionInventoryDescriptor.path,
      loadout: LcuPaths.loadouts.account,
    }
    const tab = failed === 'catalog' || failed === 'loadout' ? 'Emotes' : 'Tacticians'

    await open('finalization', ARAM)
    await click(tab, '[role="tab"]')
    await click(tab === 'Emotes' ? 'Left: None' : 'About Sim Dragon')
    expect(document.querySelector(SHEET)).not.toBeNull()
    await loseConnection()
    await become({ owner: OTHER })
    replies.set(paths[failed], { content: null, status: 500 })
    await reconnect()
    await settle(400)
    expect(document.querySelector(SHEET)).toBeNull()
    expect(document.querySelector('button[aria-label*="Sim Emote"]')).toBeNull()
    expect(find('Sim Dragon')).toBeUndefined()
    expect(isDisabled('Confirm')).toBe(true)

    if (failed === 'catalog') {
      await click('Left: None')
      expect(find('Sim Emote 05', `${SHEET} button`)).toBeUndefined()
      await click('Back', `${SHEET} button`)
      await settle(400)
    }

    await click('Picks', '[role="tab"]')

    if (tab === 'Tacticians') {
      expect(find('Tactician: Sim Dragon')).toBeUndefined()
    }

    expect(writes).toEqual([])

    await become({ owner: OTHER })
    replies.set(companionInventoryDescriptor.path, { content: withSimCompanion(111), status: 200 })
    replies.delete(emoteCatalogDescriptor.path)
    replies.delete(LcuPaths.loadouts.account)
    await comeBack()
    await click(tab, '[role="tab"]')
    expect(isDisabled('Confirm')).toBe(true)

    if (tab === 'Tacticians') {
      expect(find('Sim Turtle')?.getAttribute('aria-pressed')).toBe('true')
    } else {
      expect(find('Center: Sim Emote 03')).toBeDefined()
    }
  })

  test('a verification from the old account cannot overwrite the new inventory or announce success', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const ack = Promise.withResolvers<void>()
    const { path, queryKey } = companionInventoryDescriptor

    await open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    await click('Sim Wolf')
    await click('Confirm')
    holds.set(TAKE, ack.promise)
    await click('Save', '[role="alertdialog"] button')
    holds.set(`GET ${path}`, promise)

    const before = reads.get(path) ?? 0

    ack.reject(new Error('timeout'))
    await settle()
    expect(reads.get(path)).toBeGreaterThan(before)
    holds.clear()
    replies.set(path, { content: withSimCompanion(111), status: 200 })
    await reconnectAsOther()
    expect(find('Sim Turtle')?.getAttribute('aria-pressed')).toBe('true')
    resolve()
    await settle(500)
    expect(queryClient.getQueryData(queryKey)).toMatchObject({ selectedLoadoutItem: { itemId: 111 } })
    expect(readText()).not.toContain('Tactician saved')
    expect(writes).toHaveLength(1)
  })

  test('the same account can confirm a lost answer without another write', async () => {
    const { promise, reject } = Promise.withResolvers<void>()

    await open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    await click('Sim Wolf')
    await click('Confirm')
    holds.set(TAKE, promise)
    await click('Save', '[role="alertdialog"] button')
    reject(new Error('timeout'))
    await settle(500)
    expect(readText()).toContain('Tactician saved')
    expect(writes).toHaveLength(1)
  })

  test('a real loss and return of the same account keeps both the draft and the last PC update', async () => {
    const path = LcuPaths.loadouts.account

    await open('finalization', ARAM)
    await become({ gameId: 555 })
    await comeBack()
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    freeze(path)
    world.request('PATCH', LcuPaths.loadouts.loadout('sim-loadout'), { loadout: { EMOTES_ACE: { itemId: 9010 } } })
    flush()

    await loseConnection()
    await reconnect()
    expect(find('Left: Sim Emote 05')).toBeDefined()
    await save()
    expect(writes).toEqual([])
    expect(readText()).toContain('This was changed on your PC.')
    replies.delete(path)
    await save()
    expect(writes).toHaveLength(1)
    expect(readSlot('EMOTES_ACE')).toBe(9010)
  })

  test('an Info opener in a new account cannot receive focus from the last one', async () => {
    replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
    await open('finalization', ARAM)
    await click('Spell', '[role="tab"]')
    await click('About Heal')
    expect(document.querySelector(SHEET)).not.toBeNull()
    await reconnectAsOther()
    await settle(400)
    expect(document.querySelector(SHEET)).toBeNull()
    expect(document.activeElement).not.toBe(find('About Heal'))
    expect(writes).toEqual([])
  })

  test('a late inventory read from before the account update never populates the new picker', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const { path, queryKey } = companionInventoryDescriptor

    await open('finalization', ARAM)
    await click('Tacticians', '[role="tab"]')
    holds.set(`GET ${path}`, promise)
    void queryClient.invalidateQueries({ queryKey })
    flush()

    holds.clear()
    replies.set(path, { content: withSimCompanion(111), status: 200 })
    await become({ owner: OTHER })
    await say(LcuPaths.summoner.currentSummoner, OTHER)
    await say(LcuPaths.champSelect.session, replies.get(LcuPaths.champSelect.session)?.content)
    resolve()
    await settle(200)
    expect(find('Sim Turtle')?.getAttribute('aria-pressed')).toBe('true')
    expect(find('Sim Dragon')?.getAttribute('aria-pressed')).toBe('false')
    expect(queryClient.getQueryData(queryKey)).toMatchObject({ selectedLoadoutItem: { itemId: 111 } })
  })

  test.each(['account', 'level', 'mode', 'allowed'])('rechecks a pair of spells after a change of %s', async (change) => {
    replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
    await open('finalization', ARAM)
    await click('Spell', '[role="tab"]')

    for (const spell of SPELLS) {
      if (find(spell.name)?.getAttribute('aria-pressed') !== 'true') {
        await click(spell.name)
      }
    }

    expect(isDisabled('Confirm')).toBe(false)

    if (change === 'account') {
      await reconnectAsOther()
    } else if (change === 'level') {
      const path = LcuPaths.summoner.currentSummoner

      replies.set(path, { content: { ...captures[path].content, summonerLevel: 2 }, status: 200 })
      await comeBack()
    } else if (change === 'mode') {
      await say(gameflowSessionDescriptor.path, { gameData: { queue: { gameMode: 'CHERRY', id: ARAM } } })
    }

    find('Confirm')?.click()
    flush()

    expect(writes).toHaveLength(change === 'allowed' ? 1 : 0)
  })

  const places = [
    ['another account', { gameId: 777, owner: OTHER }],
    ['another account in the same game', { owner: OTHER }],
    ['another game', { gameId: 777 }],
  ] as const

  // Arena's champ select turned into another one, as after a lost connection
  async function becomeAram(): Promise<() => Promise<void>> {
    const paths = [LcuPaths.champSelect.session, gameflowSessionDescriptor.path]

    world.jumpToChampSelect('finalization', ARAM)

    const aram = paths.map((path) => {
      return structuredClone(world.request('GET', path))
    })

    return async () => {
      for (const [index, path] of paths.entries()) {
        const { content, status } = aram[index] ?? { content: null, status: 404 }

        replies.set(path, { content, status })
      }

      await comeBack()
    }
  }

  describe('in what is open', () => {
    const openSheetSelector = '[role="dialog"]:not([data-closed])'

    function readOpen() {
      return document.querySelector(openSheetSelector)
    }

    test("Arena's reactions are the wheel in ARAM, which has no tabs to go back", async () => {
      const turn = await becomeAram()

      await open('pick', ARENA)
      await click('Emotes', '[role="tab"]')
      await click('Reactions', '[role="tab"]')
      await click('Ace: None')
      expect(readOpen()).not.toBeNull()

      await turn()
      await settle(400)
      expect(readTabs()).toContain('Tacticians')
      expect(readOpen()).toBeNull()
      expect(find('Reactions', '[role="tab"]')).toBeUndefined()
      expect(find('Ace: None')).toBeUndefined()
      expect(document.querySelector('button[aria-label^="Center: "]')).not.toBeNull()

      // And Arena starts by its wheel
      replies.clear()
      await comeBack()
      expect(find('Ace: None')).toBeUndefined()
      expect(find('Reactions', '[role="tab"]')).toBeDefined()
      expect(writes).toEqual([])
    })

    const sheets = [
      [
        "an emote's",
        'Emotes',
        async () => {
          await click(document.querySelector('button[aria-label^="Left: "]')?.getAttribute('aria-label') ?? '')
          await click('Sim Emote 05', `${SHEET} button`)
        },
      ],
      [
        "a tactician's info",
        'Tacticians',
        async () => {
          await click('About Sim Dragon')
        },
      ],
      [
        'the abilities',
        'Picks',
        async () => {
          await click('Abilities')
        },
      ],
    ] as const

    describe.each(sheets)('%s', (_name, tab, openSheet) => {
      test.each(places)('closes in %s, and picks nothing there', async (_place, changes) => {
        await open('finalization', ARAM)
        await click(tab, '[role="tab"]')
        await openSheet()

        const late = readOpen()?.querySelector<HTMLElement>(
          tab === 'Emotes' ? 'button:not([aria-label]):not([aria-pressed])' : RADIO,
        )

        await become(changes)
        await comeBack()

        // A tap on the sheet as it goes
        late?.click()
        flush()

        await settle(400)
        expect(readOpen()).toBeNull()

        if (tab !== 'Picks') {
          expect(isDisabled('Confirm')).toBe(true)
          expect(isDisabled('Cancel')).toBe(true)
        }

        expect(writes).toEqual([])
      })

      test('stays through a lost connection in the same game', async () => {
        await open('finalization', ARAM)
        await click(tab, '[role="tab"]')
        await become({ gameId: 555 })
        await comeBack()
        await openSheet()
        await comeBack()
        expect(readOpen()).not.toBeNull()

        if (tab === 'Emotes') {
          await click('Confirm', `${SHEET} button`)
          await settle(400)
          expect(find('Left: Sim Emote 05')).toBeDefined()
        }
      })
    })

    test("a champion's abilities in the ban close in another game", async () => {
      await open('ban', ARENA)
      await click('Abilities of Champ 7')
      expect(readOpen()).not.toBeNull()

      await become({ gameId: 777 })
      await comeBack()
      await settle(400)
      expect(readOpen()).toBeNull()
      expect(writes).toEqual([])
    })
  })

  const kinds = [
    [
      'of emotes',
      'Emotes',
      async () => {
        await pickEmote('Left', 'Sim Emote 05')
      },
    ],
    [
      'of a tactician',
      'Tacticians',
      async () => {
        await click('Sim Wolf')
      },
    ],
    [
      'of no tactician',
      'Tacticians',
      async () => {
        await click('None', RADIO)
      },
    ],
  ] as const

  async function save(): Promise<void> {
    await click('Confirm')
    await click('Save', dialogButton)
    await settle(500)
  }

  describe.each(kinds)('%s', (_kind, tab, pick) => {
    test.each(['before render', 'spectating', 'transient', 'champion'])(
      'rechecks the permission after Confirm: %s',
      async (change) => {
        await open('finalization', ARAM)
        await click(tab, '[role="tab"]')
        await pick()
        await click('Confirm')

        const path = LcuPaths.champSelect.session
        const session = readSession()
        const team = Array.isArray(session.myTeam) ? session.myTeam : []
        const button = find('Save', '[role="alertdialog"] button')

        expect(button).toBeDefined()

        const changed =
          change === 'champion'
            ? {
                ...session,
                myTeam: team.map((member) => {
                  return { ...member, championId: 10 }
                }),
              }
            : { ...session, isSpectating: true }

        for (const content of change === 'transient' ? [changed, session] : [changed]) {
          emitTransportUpdate?.(path, content, 200)
        }

        if (change === 'before render') {
          expect(button?.isConnected).toBe(true)
          expect(button?.matches(':disabled')).toBe(false)
          button?.click()
        }

        flush()
        await settle()

        if (change !== 'before render') {
          button?.click()
          flush()
        }

        await settle(300)
        expect(writes).toHaveLength(change === 'champion' ? 1 : 0)

        if (change === 'transient') {
          await save()
          expect(writes).toHaveLength(1)
        }
      },
    )

    test.each(places)('is gone in %s, where a new one is saved', async (_place, changes) => {
      await open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      expect(isDisabled('Confirm')).toBe(false)

      await become(changes)
      await comeBack()
      expect(isDisabled('Confirm')).toBe(true)
      expect(isDisabled('Cancel')).toBe(true)
      expect(writes).toEqual([])

      await pick()
      await save()
      expect(writes).toHaveLength(1)
    })

    test('stays through a lost connection in the same game, and goes out only when confirmed', async () => {
      await open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      await become({ gameId: 555 })
      await comeBack()
      await pick()
      await comeBack()
      expect(isDisabled('Confirm')).toBe(false)
      expect(writes).toEqual([])

      await save()
      expect(writes).toHaveLength(1)
    })

    test('waits while the account is not the one in the game', { timeout: 15_000 }, async () => {
      replies.set(LcuPaths.summoner.currentSummoner, { content: OTHER, status: 200 })
      await open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      expect(isDisabled('Confirm')).toBe(true)
      expect(readText()).toContain('Checking whose account this is...')

      replies.clear()
      await settle(3300)
      await pick()
      await save()
      expect(writes).toHaveLength(1)
    })

    test('waits for an account that comes with an error', async () => {
      replies.set(LcuPaths.summoner.currentSummoner, {
        content: world.request('GET', LcuPaths.summoner.currentSummoner).content,
        status: 500,
      })

      await open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      expect(isDisabled('Confirm')).toBe(true)
    })

    test.each([
      ['before SAVE', false],
      ['while it is being read', true],
    ])('is not sent once the game says it is in progress, %s', async (_when, isLate) => {
      const { promise, resolve } = Promise.withResolvers<void>()
      const { path } = gameflowSessionDescriptor

      await open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      freeze(path)

      const inProgress = { ...Object(world.request('GET', path).content), phase: 'InProgress' }

      if (!isLate) {
        await say(path, inProgress)
      }

      await click('Confirm')
      holds.set(`GET ${path}`, promise)
      await click('Save', '[role="alertdialog"] button')

      if (isLate) {
        await say(path, inProgress)
      }

      holds.clear()
      resolve()
      await settle(500)
      expect(writes).toEqual([])
      expect(readText()).toContain('It can no longer be changed in this game')
    })

    test('confirmed is not sent once the game says it is another, whatever an old answer says', async () => {
      const { path } = gameflowSessionDescriptor

      await open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      await click('Confirm')
      freeze(path)

      const { gameData } = Object(world.request('GET', path).content)

      await say(path, {
        gameData: { ...gameData, gameId: 7002, queue: { gameMode: 'CHERRY', id: ARENA } },
        phase: 'ChampSelect',
      })

      // An old answer takes the screen back
      await queryClient.invalidateQueries({ queryKey: ['lcu'] })
      flush()

      await settle(100)

      if (find('Save', '[role="alertdialog"] button') === undefined) {
        await click('Confirm')
      }

      await click('Save', '[role="alertdialog"] button')
      await settle(500)
      expect(writes).toEqual([])
      expect(readText()).toContain('It can no longer be changed in this game')
    })

    test.each(['Lobby', 'InProgress', 'left'])('being saved is not sent once out of champ select: %s', async (phase) => {
      const { promise, resolve } = Promise.withResolvers<void>()
      const path = tab === 'Emotes' ? LcuPaths.loadouts.account : companionInventoryDescriptor.path

      await open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      await click('Confirm')
      holds.set(`GET ${path}`, promise)
      await click('Save', '[role="alertdialog"] button')

      if (phase === 'left') {
        dispose?.()
        dispose = null
        flush()
      } else {
        await say(LcuPaths.gameflow.phase, phase)
        // Back before the answer comes
        await say(LcuPaths.gameflow.phase, 'ChampSelect')
      }

      holds.clear()
      resolve()
      await settle(500)
      expect(writes).toEqual([])
    })
  })
})

describe('the focus', () => {
  const focus = {
    // As the others, which focus the button first
    press: async (name: string, selector?: string): Promise<void> => {
      find(name, selector)?.focus()
      await click(name, selector)
    },

    readFocus: (): string | null | undefined => {
      const focused = document.activeElement

      return focused === document.body ? null : (focused?.getAttribute('aria-label') ?? focused?.textContent)
    },

    // As Safari, which focuses nothing by a tap
    tap: async (name: string, selector?: string): Promise<void> => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur()
      }

      flush()
      await click(name, selector)
    },
  }
  const { press, readFocus, tap } = focus
  const ways = [
    ['tapped in Safari', tap],
    ['tapped elsewhere', press],
  ] as const

  describe.each(ways)('%s', (_way, touch) => {
    test.each(['Flash', 'Heal'])('goes back to the Info of %s without selecting it', async (name) => {
      replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
      await open('finalization', ARAM)
      await click('Spell', '[role="tab"]')

      const info = find(`About ${name}`)
      const pressed = find(name)?.getAttribute('aria-pressed')

      await touch(`About ${name}`)
      await touch('Back', `${SHEET} button`)
      await settle(400)
      expect(document.activeElement).toBe(info)
      expect(find(name)?.getAttribute('aria-pressed')).toBe(pressed)
      expect(writes).toEqual([])
    })

    test.each([
      ['Emotes', 'Emotes'],
      ['Tactician', 'Tacticians'],
    ])('goes from %s in Picks to its tab', async (button, tab) => {
      await open('finalization', ARAM)
      await click('Picks', '[role="tab"]')

      const pick = [...document.querySelectorAll<HTMLElement>('button:not([role="tab"])')].find((each) => {
        return each.getAttribute('aria-label')?.startsWith(button)
      })

      await touch(pick?.getAttribute('aria-label') ?? '', 'button:not([role="tab"])')

      expect(document.activeElement).toBe(find(tab, '[role="tab"]'))
      expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
    })

    test.each([
      ['Left', 'Sim Emote 05'],
      ['Center', 'Sim Emote 05'],
    ])('goes back to %s, whatever it had', async (slot, emote) => {
      await open('finalization', ARAM)
      await click('Emotes', '[role="tab"]')

      const button = [...document.querySelectorAll<HTMLElement>('button')].find((each) => {
        return each.getAttribute('aria-label')?.startsWith(`${slot}: `)
      })
      const before = button?.getAttribute('aria-label') ?? ''

      await touch(before)
      await touch(emote, `${SHEET} button`)
      await touch('Confirm', `${SHEET} button`)
      await settle(400)
      expect(readFocus()).toBe(`${slot}: ${emote}`)
      expect(document.activeElement).toBe(button)

      // And emptied again
      await touch(`${slot}: ${emote}`)
      await touch('None', `${SHEET} input[type="radio"], ${SHEET} [role="radio"]`)
      await touch('Confirm', `${SHEET} button`)
      await settle(400)
      expect(document.activeElement).toBe(button)
      expect(readFocus()).toBe(`${slot}: None`)
    })

    test("goes back to a reaction's button", async () => {
      await open('pick', ARENA)
      await click('Emotes', '[role="tab"]')
      await click('Reactions', '[role="tab"]')

      const buttons = [...document.querySelectorAll<HTMLElement>('[role="group"] button')]

      expect(buttons).toHaveLength(4)

      for (const button of buttons) {
        await touch(button.getAttribute('aria-label') ?? '')
        await touch('Sim Emote 05', `${SHEET} button`)
        await touch('Confirm', `${SHEET} button`)
        await settle(400)
        expect(document.activeElement).toBe(button)
      }
    })

    test("goes back to a tactician's info, whose level changed", async () => {
      await open('finalization', ARAM)
      await click('Tacticians', '[role="tab"]')

      const info = document.querySelector<HTMLElement>('[role="group"] button[aria-label^="About "]')

      await touch(info?.getAttribute('aria-label') ?? '')

      const level = document.querySelector<HTMLElement>(`${SHEET} input[type="radio"], ${SHEET} [role="radio"]`)

      level?.click()
      flush()

      await touch('Back', `${SHEET} button`)
      await settle(400)
      expect(info).not.toBeNull()
      expect(document.activeElement).toBe(info)
    })

    test.each([
      [
        'Emotes',
        async () => {
          await pickEmote('Left', 'Sim Emote 05')
        },
        async () => {
          await pickEmote('Left', 'Sim Emote 06')
        },
      ],
      [
        'Tacticians',
        async () => {
          await click('Sim Wolf')
        },
        async () => {
          await click('None', RADIO)
        },
      ],
    ])('goes back to CONFIRM if not saved, and to %s once saved or discarded', async (tab, pick, pickAnother) => {
      await open('finalization', ARAM)
      await click(tab, '[role="tab"]')
      await pick()
      await touch('Confirm')
      await touch('Cancel', '[role="alertdialog"] button')
      await settle(300)
      expect(readFocus()).toBe('Confirm')

      await touch('Confirm')
      await touch('Save', '[role="alertdialog"] button')
      await settle(500)
      expect(writes).toHaveLength(1)
      expect(document.activeElement).toBe(find(tab, '[role="tab"]'))

      await pickAnother()
      await touch('Cancel')
      expect(document.activeElement).toBe(find(tab, '[role="tab"]'))
    })
  })

  test('stays where the player took it, as what they picked is being saved', async () => {
    const { promise, resolve } = Promise.withResolvers<void>()

    await open('finalization', ARAM)
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    holds.set(SAVE, promise)
    await press('Confirm')
    await press('Save', '[role="alertdialog"] button')
    await settle(300)
    find('Show teams')?.focus()
    expect(readFocus()).toBe('Show teams')
    resolve()
    await settle(500)
    expect(writes).toHaveLength(1)
    expect(readFocus()).toBe('Show teams')
  })

  test('is not taken from what opens over the rest as the dialog leaves', async () => {
    const over = document.createElement('button')

    await open('finalization', ARAM)
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    await press('Confirm')
    document.body.append(over)
    over.focus()
    flush()

    // The PC starts the game under it
    const session = readSession()

    replies.set(LcuPaths.champSelect.session, {
      content: { ...session, timer: { ...Object(session.timer), phase: 'GAME_STARTING' } },
      status: 200,
    })

    await say(LcuPaths.champSelect.session, replies.get(LcuPaths.champSelect.session)?.content)
    await settle(300)
    expect(find('Save', '[role="alertdialog"] button')).toBeUndefined()
    expect(document.activeElement).toBe(over)
  })

  test('leaves no active emote shortcut or hidden confirmation when the game starts', async () => {
    await open('finalization', ARAM)
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    await press('Confirm')
    expect(readFocus()).toBe('Cancel')

    const session = readSession()

    await say(LcuPaths.champSelect.session, { ...session, timer: { ...Object(session.timer), phase: 'GAME_STARTING' } })
    await settle(300)
    expect(document.activeElement?.closest('[role="alertdialog"], [hidden], [inert]')).toBeNull()
    expect(isDisabled('Emotes')).toBe(true)

    find('Emotes')?.click()
    flush()

    expect(find('Left: Sim Emote 05')).toBeUndefined()
    expect(writes).toEqual([])
  })
})

test('an emote without art shows its name in the catalog', async () => {
  const name = 'Fern – Extraordinarily Long Celebration Without Artwork'
  const { content, status } = world.request('GET', emoteCatalogDescriptor.path)
  const list = Array.isArray(content) ? content : []

  replies.set(emoteCatalogDescriptor.path, {
    content: list.map((emote) => {
      if (emote.name === 'Sim Emote 07') {
        return { ...emote, imagePath: '', name }
      }

      return emote.name === 'Sim Emote 05' ? { ...emote, imagePath: '' } : emote
    }),
    status,
  })

  await open('finalization', ARAM)
  await click('Emotes', '[role="tab"]')

  const [slot] = document.querySelectorAll<HTMLElement>('[role="group"] button')

  await click(slot?.getAttribute('aria-label') ?? '')
  expect(find(name, `${SHEET} button`)?.getAttribute('aria-label')).toBe(name)
  expect(find(name, `${SHEET} button`)?.textContent).toBe(name)
  expect(find('Sim Emote 05', `${SHEET} button`)?.querySelector('img')).toBeNull()
  expect(find('Sim Emote 06', `${SHEET} button`)?.querySelector('img')).not.toBeNull()
})

test('an ability is named under its art and in its text, not over it too', async () => {
  await open('finalization', ARAM)
  await click('Picks', '[role="tab"]')
  await click('Abilities')

  const tiles = [...document.querySelectorAll(`${SHEET} [role="group"] button`)]

  expect(tiles).toHaveLength(5)

  for (const tile of tiles) {
    expect(tile.getAttribute('aria-label')).toMatch(/^(?<ability>Passive|[QWER]): ./)
    expect(tile.textContent).toBe('')
  }

  expect(tiles[0]?.getAttribute('aria-pressed')).toBe('true')
})

function pickLabel(button: HTMLButtonElement) {
  return button.getAttribute('aria-label')
}

function pickButtons() {
  return [...document.querySelectorAll<HTMLButtonElement>('[role="tabpanel"]:not([hidden]) button[aria-label]')]
}

test.each([
  ['Arena', ARENA, ['Emotes']],
  ['ARAM', ARAM, ['Rune', 'Tactician: Sim Dragon', 'Emotes']],
  ['Draft', DRAFT, ['Rune', 'Ward skin']],
] as const)('%s keeps every pick read-only when the game starts', async (_mode, queue, extra) => {
  const labels = ['Champion', 'Cosmetics', 'Spell 1', 'Spell 2', ...extra]

  await open(queue === ARENA ? 'pick' : 'finalization', queue)
  await click('Picks', '[role="tab"]')
  expect(pickButtons().map(pickLabel)).toEqual(labels)

  expect(
    pickButtons().filter((button) => {
      return button.disabled
    }),
  ).toHaveLength(0)

  await click('Spell 1')
  expect(find('Spell', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')

  let save: HTMLElement | undefined

  if (queue === ARAM) {
    await click('Emotes', '[role="tab"]')
    await pickEmote('Left', 'Sim Emote 05')
    await click('Confirm')
    save = find('Save', '[role="alertdialog"] button')
    expect(save).toBeDefined()
    expect(document.activeElement).toBe(find('Cancel', '[role="alertdialog"] button'))
  } else {
    await click('Picks', '[role="tab"]')
    find('Spell 2')?.focus()
    expect(document.activeElement).toBe(find('Spell 2'))
  }

  const session = readSession()

  await say(LcuPaths.champSelect.session, { ...session, timer: { ...Object(session.timer), phase: 'GAME_STARTING' } })
  await settle(300)
  expect(readTabs()).toEqual([])
  expect(find('Next')).toBeUndefined()
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()

  const picks = pickButtons()

  expect(picks.map(pickLabel)).toEqual(labels)

  save?.click()

  for (const button of picks) {
    button.click()
  }

  flush()

  await settle()
  expect(pickButtons()).toEqual(picks)
  expect(document.querySelector('[role="dialog"], [role="alertdialog"], [role="tab"]')).toBeNull()
  expect(writes).toEqual([])

  expect(
    picks
      .filter((button) => {
        return !button.matches(':disabled')
      })
      .map(pickLabel),
  ).toEqual([])

  expect(document.activeElement?.closest(':disabled, [hidden], [inert]')).toBeNull()
})

function readArt(button: HTMLElement | undefined) {
  const image = button?.querySelector('img')

  if (!image) {
    throw new Error('Expected art in the button')
  }

  return image
}

test('a failed emote image shows one name like missing art and recovers on a new URL', async () => {
  const { path, queryKey } = emoteCatalogDescriptor
  const { content, status } = world.request('GET', path)
  const list = Array.isArray(content) ? content : []

  function catalog(imagePath: string) {
    return list.map((emote) => {
      if (emote.name === 'Sim Emote 05') {
        return { ...emote, imagePath, name: 'Cloud' }
      }

      return emote.name === 'Sim Emote 06' ? { ...emote, imagePath: '', name: 'Elm' } : emote
    })
  }

  replies.set(path, { content: catalog('/cloud.png'), status })
  await open('finalization', ARAM)
  await click('Emotes', '[role="tab"]')
  await click('Left: None')

  const cloud = find('Cloud', `${SHEET} button`)
  const elm = find('Elm', `${SHEET} button`)
  const first = readArt(cloud)

  expect(elm?.getAttribute('aria-label')).toBe('Elm')
  expect(cloud?.getAttribute('aria-pressed')).toBe('false')
  expect(cloud?.getAttribute('aria-label')).toBeNull()
  expect(cloud?.lastElementChild?.className).not.toBe(elm?.lastElementChild?.className)

  cloud?.focus()
  first.dispatchEvent(new Event('error'))
  flush()

  expect(document.activeElement).toBe(cloud)
  expect(cloud?.getAttribute('aria-label')).toBe('Cloud')
  expect(cloud?.textContent).toBe('Cloud')
  expect(cloud?.querySelector('img')).toBeNull()
  expect(cloud?.lastElementChild?.className).toBe(elm?.lastElementChild?.className)
  await click('Cloud', `${SHEET} button`)
  expect(cloud?.getAttribute('aria-pressed')).toBe('true')
  expect(cloud?.textContent).toBe('Cloud')
  replies.set(path, { content: catalog('/sun.png'), status })
  await queryClient.invalidateQueries({ queryKey })
  flush()

  await settle()

  const next = readArt(cloud)
  const pending = next.className

  expect(next.src).toContain('sun.png')
  expect(cloud?.getAttribute('aria-label')).toBeNull()
  expect(cloud?.lastElementChild?.className).not.toBe(elm?.lastElementChild?.className)
  first.dispatchEvent(new Event('error'))
  next.dispatchEvent(new Event('load'))
  flush()

  expect(readArt(cloud)).toBe(next)
  expect(next.className).not.toBe(pending)
  expect(cloud?.textContent).toBe('Cloud')
  expect(writes).toEqual([])
})

test.each(['wheel', 'reaction', 'Picks'])('a failed emote image keeps the %s button named and marked', async (place) => {
  await open('pick', ARENA)
  await click('Emotes', '[role="tab"]')

  let label = 'Right: Sim Emote 03'

  if (place === 'reaction') {
    await click('Reactions', '[role="tab"]')
    label = 'Start: Sim Emote 01'
  }

  if (place === 'Picks') {
    await click('Picks', '[role="tab"]')
    label = 'Emotes'
  }

  const button = find(label, 'button:not([role="tab"])')
  const image = readArt(button)

  expect(button?.querySelector('svg')).toBeNull()
  image.dispatchEvent(new Event('error'))
  flush()

  expect(find(label, 'button:not([role="tab"])')).toBe(button)
  expect(button?.querySelector('img')).toBeNull()
  expect(button?.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
  expect(button?.textContent).toBe('')

  if (place === 'wheel') {
    expect(readArt(find('Center: Sim Emote 03')).src).toBe(image.src)
    await pickEmote('Right', 'Sim Emote 05')
    expect(find('Right: Sim Emote 05')).toBe(button)
    expect(readArt(button).src).not.toBe(image.src)
    expect(button?.querySelector('svg')).toBeNull()
  }

  expect(writes).toEqual([])
})

test.each(['Spell', 'Rune', 'Picks'])(
  'ARAM cards close loadout access from %s and leave the chosen spells alone',
  async (tab) => {
    replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
    await open('finalization', ARAM)

    const session = readSession()
    const team = Array.isArray(session.myTeam) ? session.myTeam : []
    const locked = {
      ...session,
      allowSubsetChampionPicks: true,
      myTeam: team.map((member) => {
        return member.cellId === session.localPlayerCellId ? { ...member, spell1Id: 7, spell2Id: 4 } : member
      }),
    }
    const cards = { ...locked, timer: { ...Object(session.timer), phase: 'BAN_PICK' } }

    await say(LcuPaths.champSelect.session, locked)
    await click('Picks', '[role="tab"]')

    const first = readArt(find('Spell 1')).src
    const second = readArt(find('Spell 2')).src

    expect(first).not.toBe(second)
    await click(tab, '[role="tab"]')
    expect(find(tab, '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    await say(LcuPaths.champSelect.session, cards)
    expect(readTabs()).toEqual(['Champion', 'Picks'])
    expect(find('Picks', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    expect(pickButtons().map(pickLabel)).toEqual(['Champion', 'Cosmetics'])
    expect(isDisabled('Next')).toBe(true)
    expect(find('Confirm')).toBeUndefined()
    expect(find('Flash')).toBeUndefined()
    expect(readText()).not.toContain('Select runes')
    expect(readText()).not.toContain('Select spells')
    expect(document.activeElement?.closest(':disabled, [hidden], [inert]')).toBeNull()
    await click('Abilities')
    expect(document.querySelector(SHEET)).not.toBeNull()
    await click('Close', `${SHEET} button`)
    await settle(400)
    await say(LcuPaths.champSelect.session, locked)
    expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Tacticians', 'Emotes'])
    expect(find('Picks', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    expect(readArt(find('Spell 1')).src).toBe(first)
    expect(readArt(find('Spell 2')).src).toBe(second)
    await click('Rune', 'button:not([role="tab"])')
    expect(find('Rune', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    await click('Spell', '[role="tab"]')
    expect(find('Flash')?.getAttribute('aria-pressed')).toBe('true')
    expect(find('Heal')?.getAttribute('aria-pressed')).toBe('true')
    expect(writes).toEqual([])
  },
)

test('ordinary BAN_PICK without cards keeps spell, rune and ward shortcuts', async () => {
  await open('pick', DRAFT)
  expect(readSession()).toMatchObject({ allowSubsetChampionPicks: false, timer: { phase: 'BAN_PICK' } })
  expect(readTabs()).toEqual(['Champion', 'Spell', 'Picks', 'Rune', 'Wards'])
  await click('Picks', '[role="tab"]')
  expect(isDisabled('Spell 1')).toBe(false)
  expect(isDisabled('Spell 2')).toBe(false)
  expect(isDisabled('Ward skin')).toBe(false)
  await click('Rune', 'button:not([role="tab"])')
  expect(find('Rune', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
  expect(writes).toEqual([])
})

function runeStyle(id: number, other: number, base: number) {
  return {
    allowedSubStyles: [other],
    defaultSubStyle: other,
    iconPath: `/${id}.png`,
    id,
    name: `Style ${id}`,
    slots: [
      { perks: [base + 1, base + 5], type: 'kKeyStone' },
      ...[2, 3, 4].map((offset) => {
        return { perks: [base + offset], type: 'kMixedRegularSplashable' }
      }),
      ...[301, 302, 303].map((shard) => {
        return { perks: [shard], type: 'kStatMod' }
      }),
    ],
  }
}

describe('rune writes across session updates', () => {
  const { perks, champSelect } = LcuPaths
  const { queryKey } = champSelectSessionDescriptor
  const original = [101, 102, 103, 104, 202, 203, 301, 302, 303]
  const changed = [105, ...original.slice(1)]
  const page = {
    id: 2,
    isActive: false,
    isEditable: true,
    name: 'Page 2',
    order: 2,
    primaryStyleId: 8000,
    selectedPerkIds: original,
    subStyleId: 8100,
  }
  const expected = [
    { body: { ...page, selectedPerkIds: changed }, path: `PUT ${perks.page(2)}` },
    { body: 2, path: `PUT ${perks.currentPage}` },
    { body: { spell1Id: 4, spell2Id: 7 }, path: `PATCH ${champSelect.mySelection}` },
  ]

  async function openPage(editor: boolean) {
    world.request('POST', perks.pages, { ...page, isActive: true, name: 'Page 1', order: 1 })
    world.request('POST', perks.pages, page)
    world.request('PUT', perks.currentPage, 1)
    replies.set(perks.styles, { content: [runeStyle(8000, 8100, 100), runeStyle(8100, 8000, 200)], status: 200 })

    replies.set(perks.perks, {
      content: [...original, 105, 201, 204, 205].map((id) => {
        return { iconPath: `/${id}.png`, id, name: `Perk ${id}` }
      }),
      status: 200,
    })

    replies.set(LcuPaths.assetServing.summonerSpells, { content: SPELLS, status: 200 })
    await open('finalization', ARAM)

    const session = champSelectSessionDescriptor.parse(readSession())
    const champion = session?.myTeam?.find(({ cellId }) => {
      return cellId === session.localPlayerCellId
    })?.championId

    if (!champion) {
      throw new Error('Expected a locked champion')
    }

    replies.set(perks.recommendedPages(champion, 'NONE', 12), {
      content: [
        {
          keystone: { id: 105, recommendationDescriptor: 'Suggestion' },
          perks: changed.map((id) => {
            return { id }
          }),
          primaryPerkStyleId: 8000,
          secondaryPerkStyleId: 8100,
          summonerSpellIds: [4, 7],
        },
      ],
      status: 200,
    })

    await click('Rune', '[role="tab"]')
    await click('Page 2')
    await click(editor ? 'Edit Page 2' : 'Recommender')

    if (editor) {
      await click('Perk 105', `${SHEET} button`)
    }

    return readSession()
  }

  function deliverSession(content: unknown, path: string = champSelect.session) {
    emitTransportUpdate?.(path, content, 200)
  }

  test.each([true, false])('Mayhem closes an open sheet and invalidates its tap before render (editor: %s)', async (editor) => {
    const session = await openPage(editor)
    const confirm = find('Confirm', `${SHEET} button`)

    expect(confirm).toBeDefined()
    deliverSession({ ...session, gameMode: 'KIWI' })
    confirm?.click()
    flush()

    await settle()
    expect(writes).toEqual([])
    expect(readTabs()).not.toContain('Rune')
    expect(find('Picks', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
    expect(readText()).not.toContain('Select runes')
    await say(champSelect.session, session)
    expect(readTabs()).toContain('Rune')
    expect(find('Picks', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
    expect(writes).toEqual([])
  })

  test('Mayhem from gameflow counts only for this game, even before the map arrives', async () => {
    const session = await openPage(true)
    const queue = { gameMode: 'KIWI', id: ARAM }
    const { path } = gameflowSessionDescriptor

    await say(path, { gameData: { gameId: 99, queue } })
    expect(find('Confirm', `${SHEET} button`)).toBeDefined()
    await say(path, { gameData: { gameId: session.gameId, queue } })
    expect(readTabs()).not.toContain('Rune')
    expect(find('Edit Page 2')).toBeUndefined()
    expect(writes).toEqual([])
  })

  test.each([true, false])('a temporary rune suppression stops pending actions (editor: %s)', async (editor) => {
    const session = await openPage(editor)
    const pages = Promise.withResolvers<void>()
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const sent = editor ? expected.slice(0, 1) : []

    holds.set(`GET ${perks.pages}`, pages.promise)
    await click('Confirm', `${SHEET} button`)
    expect(writes).toEqual(sent)
    deliverSession({ gameData, map }, gameflowSessionDescriptor.path)
    deliverSession({ gameData, map: { id: 12 } }, gameflowSessionDescriptor.path)
    holds.clear()
    pages.resolve()
    flush()

    await settle()
    expect(writes).toEqual(sent)
    expect(readTabs()).toContain('Rune')
  })

  test.each([0, 1, 2])('Mayhem cancels the pending send after %s recommendation writes', async (sent) => {
    const session = await openPage(false)
    const pending = Promise.withResolvers<void>()
    const key = `SEND ${expected[sent]?.path}`
    const held = vi.spyOn(holds, 'get')

    holds.set(key, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(held).toHaveBeenCalledWith(key)
    expect(writes).toEqual(expected.slice(0, sent))
    await say(champSelect.session, { ...session, queueId: 2400 })
    await say(champSelect.session, session)
    holds.delete(key)
    pending.resolve()
    await settle()
    expect(writes).toEqual(expected.slice(0, sent))
    expect(readTabs()).toContain('Rune')
  })

  test('a late map read cannot restore the editor after rune suppression', async () => {
    const session = await openPage(true)
    const { path, queryKey: gameflowKey } = gameflowSessionDescriptor
    const stale = Promise.withResolvers<void>()
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }

    holds.set(`GET ${path}`, stale.promise)

    const pending = queryClient.invalidateQueries({ exact: true, queryKey: gameflowKey })

    await say(path, { gameData, map })
    holds.clear()
    stale.resolve()
    await pending
    await settle()
    expect(readTabs()).not.toContain('Rune')
    expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
    await say(path, { gameData, map: { id: 12 } })
    await click('Rune', '[role="tab"]')
    await click('Page 2')
    expect(find('Edit Page 2')).toBeDefined()
    expect(find('Recommender')).toBeDefined()
    expect(writes).toEqual([])
  })

  const windows = [
    ['save recommendation', 0],
    ['activate recommendation', 1],
    ['apply spells', 2],
    ['activate edit', 1],
  ] as const

  for (const [step, sent] of windows) {
    const editor = step === 'activate edit'
    const path = editor ? perks.pages : champSelect.session
    const key = `GET ${path}`
    const total = editor ? 2 : 3

    const sources = ['control', 'update', 'rendered']

    if (!editor) {
      sources.push('read')
    }

    test.each(sources)(`${step}: %s`, async (source) => {
      const session = await openPage(editor)
      const blocked = { ...session, timer: { ...Object(session.timer), phase: 'GAME_STARTING' } }
      const confirm = find('Confirm', `${SHEET} button`)
      const first = reads.get(path) ?? 0
      const prior = editor ? 0 : sent
      let held = Promise.withResolvers<void>()
      const answer = source === 'read' ? blocked : session

      holds.set(key, held.promise)

      if (!editor) {
        replies.set(path, { content: prior === 0 ? answer : session, status: 200 })
      }

      await click('Confirm', `${SHEET} button`)

      for (let i = 1; i <= prior; i += 1) {
        expect(reads.get(path)).toBe(first + i)
        expect(writes).toEqual(expected.slice(0, i - 1))

        if (i === prior) {
          replies.set(path, { content: answer, status: 200 })
        }

        held.resolve()
        held = Promise.withResolvers<void>()
        holds.set(key, held.promise)
        await settle()
      }

      expect(reads.get(path)).toBe(first + prior + 1)
      expect(writes).toEqual(expected.slice(0, sent))
      expect(queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })

      if (source === 'rendered') {
        await say(champSelect.session, blocked)
        expect(readTabs()).toEqual([])
      }

      // Release the same response on either side of unmount.
      if (source === 'update') {
        deliverSession(blocked)
        expect(queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'GAME_STARTING' } })
      }

      expect(confirm?.isConnected).toBe(source !== 'rendered')
      holds.delete(key)
      held.resolve()
      flush()

      await settle()
      expect(writes).toEqual(expected.slice(0, source === 'control' ? total : sent))

      if (source === 'read') {
        expect(queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
        expect(readText()).toContain('Something went wrong.')
      }
    })
  }

  test.each([
    ['cards', { allowSubsetChampionPicks: true, timer: { phase: 'BAN_PICK' } }, false],
    ['ordinary picks', { allowSubsetChampionPicks: false, timer: { phase: 'BAN_PICK' } }, true],
    ['unknown phase', { timer: {} }, true],
    ['another game', { gameId: 99 }, false],
  ] as const)('recommendation read with %s', async (_name, fields, allowed) => {
    const session = await openPage(false)

    replies.set(champSelect.session, { content: { ...session, ...fields }, status: 200 })
    await click('Confirm', `${SHEET} button`)
    expect(writes).toEqual(allowed ? expected : [])
  })

  test.each([false, true])('a late session read cannot undo the cards update (editor: %s)', async (editor) => {
    const session = await openPage(editor)
    const pages = Promise.withResolvers<void>()
    const stale = Promise.withResolvers<void>()
    const key = `GET ${perks.pages}`
    const before = reads.get(perks.pages) ?? 0

    holds.set(key, pages.promise)
    await click('Confirm', `${SHEET} button`)
    expect(reads.get(perks.pages)).toBe(before + 1)
    expect(writes).toEqual(editor ? expected.slice(0, 1) : [])
    holds.set(`GET ${champSelect.session}`, stale.promise)

    const pending = queryClient.invalidateQueries({ exact: true, queryKey })

    await beforeRender(async () => {
      deliverSession({ ...session, allowSubsetChampionPicks: true, timer: { phase: 'BAN_PICK' } })
      expect(queryClient.getQueryData(queryKey)).toMatchObject({ allowSubsetChampionPicks: true, timer: { phase: 'BAN_PICK' } })
      holds.clear()
      stale.resolve()
      await pending
      expect(queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
      expect(find('Confirm', `${SHEET} button`)?.isConnected).toBe(true)
      pages.resolve()
    })

    await settle()
    expect(writes).toEqual(editor ? expected.slice(0, 1) : [])
  })

  async function expectRunesUnavailable() {
    expect(writes).toEqual([])

    if (find('Back', `${SHEET} button`)) {
      await click('Back', `${SHEET} button`)
      await settle(400)
    }

    if (find(page.name, RADIO) && !isDisabled('Confirm')) {
      await click('Confirm')
    }

    expect(writes).toEqual([])
    expect(readTabs()).not.toContain('Rune')
    expect(find('Edit Page 2')).toBeUndefined()
    expect(find('Recommender')).toBeUndefined()
    expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
    expect(readTabs()).toContain('Spell')
  }

  test.each([{ queueId: 2400 }, { gameMode: 'KIWI' }])('private Mayhem session blocks the list: %o', async (mode) => {
    const session = await openPage(false)
    const count = reads.get(champSelect.session) ?? 0

    replies.set(champSelect.session, { content: { ...session, ...mode }, status: 200 })
    await click('Confirm', `${SHEET} button`)
    expect(reads.get(champSelect.session)).toBeGreaterThan(count)
    await expectRunesUnavailable()
    await say(gameflowSessionDescriptor.path, { gameData: { gameId: 99, queue: { id: ARAM } }, map: { id: 12 } })
    expect(readTabs()).not.toContain('Rune')
    await say(champSelect.session, session)
    await click('Rune', '[role="tab"]')
    await click('Page 2')
    expect(find('Edit Page 2')).toBeDefined()
    await click('Confirm')
    expect(writes).toEqual([expected[1]])
  })

  test('private map suppression survives an unrelated gameflow during the read', async () => {
    const session = await openPage(false)
    const { path } = gameflowSessionDescriptor
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const pending = Promise.withResolvers<void>()
    const count = reads.get(path) ?? 0

    replies.set(path, { content: { gameData, map }, status: 200 })
    holds.set(`GET ${path}`, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(reads.get(path)).toBeGreaterThan(count)
    await say(path, { gameData: { ...gameData, gameId: 99 }, map: { id: 12 } })
    pending.resolve()
    await settle()
    await expectRunesUnavailable()
    await say(champSelect.session, session)
    expect(readTabs()).not.toContain('Rune')
    await say(path, { gameData, map: { id: 12 } })
    expect(readTabs()).toContain('Rune')
  })

  test.each(['map', 'session'])('a late private %s cannot disable runes in another selection', async (source) => {
    const session = await openPage(false)
    const path = source === 'map' ? gameflowSessionDescriptor.path : champSelect.session
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const content = source === 'map' ? { gameData, map } : { ...session, queueId: 2400 }
    const pending = Promise.withResolvers<void>()
    const count = reads.get(path) ?? 0

    replies.set(path, { content, status: 200 })
    holds.set(`GET ${path}`, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(reads.get(path)).toBeGreaterThan(count)
    await say(champSelect.session, { ...session, gameId: 99 })
    pending.resolve()
    await settle()
    expect(writes).toEqual([])
    expect(readTabs()).toContain('Rune')
    expect(queryClient.getQueryData(queryKey)).toMatchObject({ gameId: 99, queueId: ARAM })
  })

  test('a newer session allows another tap after a stale private Mayhem reply', async () => {
    const session = await openPage(false)
    const pending = Promise.withResolvers<void>()
    const count = reads.get(champSelect.session) ?? 0

    replies.set(champSelect.session, { content: { ...session, queueId: 2400 }, status: 200 })
    holds.set(`GET ${champSelect.session}`, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(reads.get(champSelect.session)).toBeGreaterThan(count)
    await say(champSelect.session, session)
    pending.resolve()
    await settle()
    expect(writes).toEqual([])
    expect(readTabs()).toContain('Rune')
    await click('Back', `${SHEET} button`)
    await settle(400)
    await click('Confirm')
    expect(writes).toEqual([expected[1]])
  })

  test('private map suppression also rules out manual activation from the list', async () => {
    const session = await openPage(false)
    const { path } = gameflowSessionDescriptor
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const count = reads.get(path) ?? 0

    replies.set(path, { content: { gameData, map }, status: 200 })
    await click('Confirm', `${SHEET} button`)
    expect(reads.get(path)).toBeGreaterThan(count)
    await expectRunesUnavailable()
    await say(champSelect.session, session)
    expect(readTabs()).not.toContain('Rune')
    await say(path, { gameData: { ...gameData, gameId: 99 }, map: { id: 12 } })
    expect(readTabs()).not.toContain('Rune')
    await say(path, { gameData, map: { id: 12 } })
    await click('Rune', '[role="tab"]')
    await click('Page 2')
    await click('Confirm')
    expect(writes).toEqual([expected[1]])
  })

  test('an older private map cannot undo a newer update allowing runes', async () => {
    const session = await openPage(false)
    const { path } = gameflowSessionDescriptor
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }
    const pending = Promise.withResolvers<void>()
    const count = reads.get(path) ?? 0

    replies.set(path, { content: { gameData, map }, status: 200 })
    holds.set(`GET ${path}`, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(reads.get(path)).toBeGreaterThan(count)
    await say(path, { gameData, map: { id: 12 } })
    pending.resolve()
    await settle()
    expect(writes).toEqual([])
    expect(readTabs()).toContain('Rune')
    await click('Back', `${SHEET} button`)
    await settle(400)
    await click('Confirm')
    expect(writes).toEqual([expected[1]])
  })

  test.each([true, false])('a held page PUT belongs to the route, leaving for lobby: %s', async (leave) => {
    const session = await openPage(true)
    const pending = Promise.withResolvers<void>()
    const key = `SEND PUT ${perks.page(2)}`
    const held = vi.spyOn(holds, 'get')

    holds.set(key, pending.promise)
    await click('Confirm', `${SHEET} button`)
    expect(held).toHaveBeenCalledWith(key)
    expect(writes).toEqual([])

    if (leave) {
      leaveSelection()
      await settle()
      expect(readText()).toContain('Lobby')
      expect(readTabs()).toEqual([])

      const next = { ...session, gameId: 99, queueId: 2400, timer: { phase: 'FINALIZATION' } }

      await say(champSelect.session, next)
      queryClient.setQueryData(queryKey, champSelectSessionDescriptor.parse(next))
    } else {
      await click('Picks', '[role="tab"]')
    }

    pending.resolve()
    await settle()
    expect(writes).toEqual(leave ? [] : expected.slice(0, 1))
  })

  test('another game in queue 450 cannot lift current map suppression', async () => {
    const session = await openPage(true)
    const { path } = gameflowSessionDescriptor
    const gameData = { gameId: session.gameId, queue: { id: ARAM } }
    const map = { id: 12, properties: { suppressRunesMasteriesPerks: true } }

    await say(path, { gameData, map })
    expect(readTabs()).not.toContain('Rune')
    await say(path, { gameData: { ...gameData, gameId: 99 }, map: { id: 12 } })
    expect(readTabs()).not.toContain('Rune')
    await say(champSelect.session, session)
    expect(readTabs()).not.toContain('Rune')
    await say(path, { gameData, map: { id: 12 } })
    await click('Rune', '[role="tab"]')
    await click('Page 2')
    expect(find('Edit Page 2')).toBeDefined()
    expect(find('Recommender')).toBeDefined()
    await say(path, { gameData, map })
    expect(readTabs()).not.toContain('Rune')
    await say(champSelect.session, { ...session, gameId: 100 })
    expect(readTabs()).toContain('Rune')
    expect(writes).toEqual([])
  })

  test('the map can still suppress a recommendation during finalization', async () => {
    const session = await openPage(false)

    replies.set(gameflowSessionDescriptor.path, {
      content: {
        gameData: { gameId: session.gameId, queue: { id: ARAM } },
        map: { id: 12, properties: { suppressRunesMasteriesPerks: true } },
      },
      status: 200,
    })

    await click('Confirm', `${SHEET} button`)
    expect(writes).toEqual([])
    expect(readText()).toContain('Something went wrong.')
  })

  test('a queued page write still checks the phase at dispatch', async () => {
    const session = await openPage(false)
    let atDispatch: unknown
    const stop = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'pending') {
        stop()
        deliverSession({ ...session, timer: { phase: 'GAME_STARTING' } })
        atDispatch = { sent: writes.length, session: queryClient.getQueryData(queryKey) }
      }
    })

    await click('Confirm', `${SHEET} button`)
    expect(atDispatch).toMatchObject({ sent: 0, session: { timer: { phase: 'GAME_STARTING' } } })
    expect(writes).toEqual([])
  })

  test('a failed activation reports the partial save without sending spells or retrying', async () => {
    await openPage(false)
    replies.set(`PUT ${perks.currentPage}`, { content: null, status: 500 })
    await click('Confirm', `${SHEET} button`)
    expect(writes).toEqual(expected.slice(0, 2))
    expect(readText()).toContain('Something went wrong.')
  })

  describe('retrying activation from the rune list', () => {
    const { session: path } = champSelect
    const saved = expected.slice(0, 1)
    const activated = expected.slice(0, 2)

    async function saveBeforeLock(phase: string, recoverWhileSaving = false) {
      const session = await openPage(true)
      const pages = Promise.withResolvers<void>()
      const stale = Promise.withResolvers<void>()
      const before = reads.get(perks.pages) ?? 0
      const first = reads.get(path) ?? 0

      holds.set(`GET ${perks.pages}`, pages.promise)
      await click('Confirm', `${SHEET} button`)
      expect(writes).toEqual(saved)
      expect(reads.get(perks.pages)).toBe(before + 1)
      holds.set(`GET ${path}`, stale.promise)

      const pending = queryClient.invalidateQueries({ exact: true, queryKey })

      expect(reads.get(path)).toBe(first + 1)

      // The transport captured FINALIZATION before the update. Only that old read can answer now.
      await beforeRender(async () => {
        const blocked = { ...session, allowSubsetChampionPicks: phase === 'BAN_PICK', timer: { phase } }

        replies.set(path, { content: blocked, status: 200 })
        deliverSession(blocked)

        expect(queryClient.getQueryData(queryKey)).toMatchObject({
          allowSubsetChampionPicks: phase === 'BAN_PICK',
          timer: { phase },
        })

        stale.resolve()
        await pending
        expect(queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
        expect(find('Confirm', `${SHEET} button`)?.isConnected).toBe(true)

        if (recoverWhileSaving) {
          deliverSession(session)
        }

        holds.clear()
        pages.resolve()
      })

      await settle(400)
      expect(writes).toEqual(saved)
      expect(reads.get(path)).toBe(first + 1)
      expect(readText()).toContain('Something went wrong.')
      expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
      expect(find('Rune', '[role="tab"]')?.getAttribute('aria-selected')).toBe('true')
      expect(isChecked('Page 2', RADIO)).toBe(true)
      expect(isDisabled('Confirm')).toBe(false)

      return { first, session }
    }

    for (const phase of ['BAN_PICK', 'GAME_STARTING']) {
      test(`${phase}: an older read cannot authorize a second tap`, async () => {
        const { first, session } = await saveBeforeLock(phase)

        await click('Confirm')
        expect(reads.get(path)).toBe(first + 1)
        expect(writes).toEqual(saved)
        await say(path, session)
        expect(writes).toEqual(saved)
        await click('Confirm')
        expect(writes).toEqual(activated)
      })

      test(`${phase}: a new read can authorize another tap`, async () => {
        const { first, session } = await saveBeforeLock(phase)

        replies.set(path, { content: session, status: 200 })
        await queryClient.invalidateQueries({ exact: true, queryKey })
        await settle()
        expect(reads.get(path)).toBe(first + 2)
        expect(writes).toEqual(saved)
        await click('Confirm')
        expect(writes).toEqual(activated)
      })
    }

    test('starting a fresh read does not authorize a tap before its answer', async () => {
      const { first, session } = await saveBeforeLock('GAME_STARTING')
      const fresh = Promise.withResolvers<void>()

      holds.set(`GET ${path}`, fresh.promise)
      replies.set(path, { content: session, status: 200 })

      const pending = queryClient.invalidateQueries({ exact: true, queryKey })

      expect(reads.get(path)).toBe(first + 2)
      await click('Confirm')
      expect(writes).toEqual(saved)
      holds.delete(`GET ${path}`)
      fresh.resolve()
      await pending
      await settle()
      expect(writes).toEqual(saved)
      await click('Confirm')
      expect(writes).toEqual(activated)
    })

    test('recovery while saving only permits the next attempt', async () => {
      await saveBeforeLock('GAME_STARTING', true)
      await click('Confirm')
      expect(writes).toEqual(activated)
    })

    test('a missing phase cannot lift a known lock, even after switching tabs', async () => {
      const { first, session } = await saveBeforeLock('BAN_PICK')

      await say(path, { ...session, timer: {} })
      await click('Picks', '[role="tab"]')
      await click('Rune', '[role="tab"]')
      await click('Page 2')
      await click('Confirm')
      expect(reads.get(path)).toBe(first + 1)
      expect(writes).toEqual(saved)
      await say(path, session)
      await click('Confirm')
      expect(writes).toEqual(activated)
    })

    test('replacing an outstanding read after the lock also permits a new tap', async () => {
      const { first, session } = await saveBeforeLock('GAME_STARTING')
      const held = Promise.withResolvers<void>()
      const key = `GET ${path}`

      holds.set(key, held.promise)
      replies.set(path, { content: session, status: 200 })

      const pending = queryClient.invalidateQueries({ exact: true, queryKey })

      expect(reads.get(path)).toBe(first + 2)

      await beforeRender(async () => {
        deliverSession({ ...session, timer: { phase: 'GAME_STARTING' } })
        holds.delete(key)
        await queryClient.invalidateQueries({ exact: true, queryKey })
        held.resolve()
        await pending
      })

      await settle()
      expect(reads.get(path)).toBe(first + 3)
      expect(writes).toEqual(saved)
      await click('Confirm')
      expect(writes).toEqual(activated)
    })

    test('an ordinary retry after a failed activation only activates the saved page', async () => {
      await openPage(true)

      const before = reads.get(path)
      const key = `PUT ${perks.currentPage}`

      replies.set(key, { content: null, status: 500 })
      await click('Confirm', `${SHEET} button`)
      await settle(400)
      expect(writes).toEqual(activated)
      replies.delete(key)
      await click('Confirm')
      expect(writes).toEqual([...activated, expected[1]])
      expect(reads.get(path)).toBe(before)
    })

    test.each(['game', 'player'])('a recommendation for another %s cannot reopen the list', async (change) => {
      const session = await openPage(false)
      const parsed = champSelectSessionDescriptor.parse(session)
      const team = parsed?.myTeam.map((member) => {
        return member.cellId === parsed.localPlayerCellId ? { ...member, puuid: 'sim-other', summonerId: 43 } : member
      })
      const other = change === 'game' ? { gameId: 99 } : { myTeam: team }

      replies.set(path, { content: { ...session, timer: { phase: 'GAME_STARTING' } }, status: 200 })
      await click('Confirm', `${SHEET} button`)
      replies.set(path, { content: { ...session, ...other }, status: 200 })
      await click('Confirm', `${SHEET} button`)
      expect(writes).toEqual([])
      await click('Back', `${SHEET} button`)
      await settle(400)
      await click('Confirm')
      expect(writes).toEqual([])
      await say(path, session)
      expect(writes).toEqual([])
      await click('Confirm')
      expect(writes).toEqual([expected[1]])
    })

    test('a lock from the recommender read also applies to the list until a fresh recommendation', async () => {
      const session = await openPage(false)

      replies.set(path, { content: { ...session, timer: { phase: 'GAME_STARTING' } }, status: 200 })
      await click('Confirm', `${SHEET} button`)
      expect(writes).toEqual([])
      await click('Back', `${SHEET} button`)
      await settle(400)
      await click('Confirm')
      expect(writes).toEqual([])
      replies.delete(path)
      await click('Recommender')
      await click('Confirm', `${SHEET} button`)
      expect(writes).toEqual(expected)
    })

    // Exercise the real subscription and snapshot ordering. Only the relay and the client data are synthetic.
    async function blockRecommendation(phase: string, heldRead: 2 | 4) {
      const order: string[] = []
      let receive: (payload: string) => void
      let reply: string | undefined

      activeTransport?.close()

      activeTransport = new LcuTransport({
        isConnected: true,
        onClose: () => {
          return () => {}
        },
        onData: (listener) => {
          receive = listener

          return () => {}
        },
        onOpen: () => {
          return () => {}
        },
        send: async (payload) => {
          const frame: unknown = JSON.parse(payload)

          if (!Array.isArray(frame)) {
            throw new Error('Expected a relay frame')
          }

          const [opcode, id, resource, method, body]: unknown[] = frame

          if (opcode === MobileOpcode.SUBSCRIBE && id === pathToObservePattern(path)) {
            order.push('subscribe')
          }

          if (opcode !== MobileOpcode.REQUEST || typeof resource !== 'string' || typeof method !== 'string') {
            return
          }

          if (method !== 'GET') {
            writes.push({ body, path: `${method} ${resource}` })
          }

          const answer = replies.get(resource) ?? world.request(method, resource, body)
          const response = JSON.stringify([MobileOpcode.RESPONSE, id, answer.status, answer.content])

          if (resource === path && method === 'GET') {
            const count = (reads.get(path) ?? 0) + 1

            order.push('GET')
            reads.set(path, count)

            if (count === heldRead) {
              reply = response

              return
            }
          }

          receive(response)
        },
      })

      const session = await openPage(false)
      const blocked = { ...session, allowSubsetChampionPicks: phase === 'BAN_PICK', timer: { phase } }

      expect(session).toMatchObject({ timer: { phase: 'FINALIZATION' } })
      expect(order).toEqual(['GET', 'subscribe', 'GET'])
      replies.set(path, { content: blocked, status: 200 })
      await click('Confirm', `${SHEET} button`)
      expect(reads.get(path)).toBe(3)
      expect(writes).toEqual([])
      expect(readText()).toContain('Something went wrong.')

      return {
        release: async () => {
          if (!reply) {
            throw new Error('No held session response')
          }

          const frame = reply

          receive(frame)
          flush()

          await settle()
        },
        update: async () => {
          const count = queryClient.getQueryState(queryKey)?.dataUpdateCount ?? 0

          replies.set(path, { content: session, status: 200 })
          receive(JSON.stringify([MobileOpcode.UPDATE, path, 200, session]))
          flush()

          await settle()
          expect(queryClient.getQueryState(queryKey)?.dataUpdateCount).toBe(count + 1)
        },
      }
    }

    async function confirmFromList(count: number) {
      await click('Back', `${SHEET} button`)
      await settle(400)
      expect(find('Confirm', `${SHEET} button`)).toBeUndefined()
      expect(isChecked('Page 2', RADIO)).toBe(true)
      expect(isDisabled('Confirm')).toBe(false)
      expect(writes).toEqual([])
      await click('Confirm')
      expect(reads.get(path)).toBe(count)
    }

    describe('rune response order', () => {
      for (const phase of ['BAN_PICK', 'GAME_STARTING']) {
        test(`${phase}: a late recommender lock cannot override a newer update`, async () => {
          const wire = await blockRecommendation(phase, 4)

          await click('Confirm', `${SHEET} button`)
          expect(reads.get(path)).toBe(4)
          expect(writes).toEqual([])
          await wire.update()
          expect(writes).toEqual([])
          await wire.release()
          await confirmFromList(4)
          expect(writes).toEqual([expected[1]])
        })

        test(`${phase}: an initial snapshot cannot lift a later recommender lock`, async () => {
          const wire = await blockRecommendation(phase, 2)
          const version = queryClient.getQueryState(queryKey)?.dataUpdateCount

          expect(queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
          await wire.release()
          expect(queryClient.getQueryState(queryKey)?.dataUpdateCount).toBe(version)
          expect(queryClient.getQueryData(queryKey)).toMatchObject({ timer: { phase: 'FINALIZATION' } })
          await confirmFromList(3)
          expect(writes).toEqual([])
          await wire.update()
          expect(writes).toEqual([])
          await click('Confirm')
          expect(writes).toEqual([expected[1]])
        })
      }

      test('a real update supersedes the pending snapshot and allows a new tap', async () => {
        const wire = await blockRecommendation('GAME_STARTING', 2)

        await wire.update()

        const updated = queryClient.getQueryState(queryKey)?.dataUpdateCount

        await wire.release()
        expect(queryClient.getQueryState(queryKey)?.dataUpdateCount).toBe(updated)
        await confirmFromList(3)
        expect(writes).toEqual([expected[1]])
      })

      test.each(['list', 'reopened editor'])('a blocked tap in the %s reports a new accessible error', async (place) => {
        const { first, session } = await saveBeforeLock('GAME_STARTING')
        const error = '[role="status"][aria-live="polite"]:not([data-closed])'
        const editor = place === 'reopened editor'

        expect(document.querySelector(error)?.textContent ?? '').toContain('Something went wrong.')
        await click('Close')
        await settle(400)

        if (editor) {
          await click('Edit Page 2')
          await click('Perk 101', `${SHEET} button`)
        }

        expect(document.querySelector(error)).toBeNull()
        await click('Confirm', editor ? `${SHEET} button` : undefined)
        expect(reads.get(path)).toBe(first + 1)
        expect(writes).toEqual(saved)

        const notice = document.querySelector(error)

        expect(notice?.textContent ?? '').toContain('Something went wrong.')
        expect(notice?.closest('[aria-hidden="true"], [hidden], [inert]')).toBeNull()
        await say(path, session)
        expect(writes).toEqual(saved)

        if (editor) {
          await click('Back', `${SHEET} button`)
          await settle(400)
        }

        await click('Confirm')
        expect(writes).toEqual(activated)
      })
    })
  })
})
