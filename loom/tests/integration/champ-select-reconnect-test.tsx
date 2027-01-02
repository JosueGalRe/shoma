import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuPaths, type LcuResult } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { EMOTE_SLOTS } from '@/core/lcu/parsers/cosmetics'
import {
  champSelectSessionDescriptor,
  companionInventoryDescriptor,
  companionPickerDescriptor,
  disabledCompanionsDescriptor,
  emoteButtonDescriptor,
  emoteCatalogDescriptor,
  emotePanelDescriptor,
  gameflowSessionDescriptor,
} from '@/core/lcu/queries'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { useAccountStore } from '@/core/state/account-store'
import { useRelayStore } from '@/core/state/relay-store'
import { i18n } from '@/i18n'
import { ChampSelectScreen } from '@/screens/champ-select/champ-select-screen'
import { createMockLcuTransport } from '@/testing/lcu-mock'

const A = { puuid: 'player-a', summonerId: 1, summonerLevel: 80 }
const B = { puuid: 'player-b', summonerId: 2, summonerLevel: 80 }
const inventory = companionInventoryDescriptor.path
const identity = LcuPaths.summoner.currentSummoner
const selection = LcuPaths.champSelect.mySelection
const spells = { Barrier: 21, Flash: 4, Ghost: 6, Heal: 7, Mark: 32 }
const reconnect = new Set<() => void>()
let transport: ReturnType<typeof createMockLcuTransport>
let container: HTMLDivElement
let dispose: (() => void) | null = null
let queueId: number

vi.mock('@/components/layout/chat-button', () => {
  return {
    ChatButton() {
      return null
    },
  }
})

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport() {
      return () => {
        return transport
      }
    },
  }
})

function collection(name: string, itemId: number) {
  const item = { contentId: name, itemId, name, owned: true }

  return { defaultItemId: 0, groups: [{ groupId: 1, groupName: 'Animals', items: [item] }], selectedLoadoutItem: item }
}

function session(player: typeof A, [spell1Id, spell2Id]: [number, number], gameId = 10) {
  return {
    actions: [],
    gameId,
    localPlayerCellId: 0,
    myTeam: [{ ...player, cellId: 0, championId: 1, spell1Id, spell2Id }],
    queueId,
    theirTeam: [],
    timer: { phase: 'FINALIZATION' },
  }
}

function enter(player: typeof A, spell1Id: number, gameId = 10) {
  const queue = { gameMode: queueId === 450 ? 'ARAM' : 'CHERRY', id: queueId }

  transport.setState(identity, player)
  transport.setState(gameflowSessionDescriptor.path, { gameData: { gameId, queue }, phase: 'ChampSelect' })
  transport.mockGameflowPhase('ChampSelect')
  transport.mockChampSelectSession(session(player, [spell1Id, 7], gameId))
}

async function settle(change?: () => void) {
  if (change) {
    change()
  }

  flush()
  await vi.advanceTimersByTimeAsync(60)
  flush()
}

function find(name: string) {
  return [...document.querySelectorAll<HTMLElement>('button, [role="tab"]')].findLast((button) => {
    return (button.getAttribute('aria-label') ?? button.textContent) === name && !button.closest('[inert], [hidden]')
  })
}

async function click(name: string) {
  const button = find(name)

  if (!button || button.matches(':disabled')) {
    throw new Error(`Unavailable: ${name}`)
  }

  await settle(() => {
    button.click()
  })
}

function Screen() {
  useLcuCacheClear()

  return <ChampSelectScreen />
}

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  await settle(() => {
    dispose?.()

    dispose = render(() => {
      return (
        <QueryClientProvider client={client}>
          <ToastProvider closeLabel="Close">
            <Screen />
          </ToastProvider>
        </QueryClientProvider>
      )
    }, container)
  })

  return client
}

async function switchTo(player: typeof A, spell: number, gameId = 10) {
  useRelayStore.setState({ status: 'lost' })
  flush()

  expect(useAccountStore.getState().puuid).toBeUndefined()
  expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull()
  enter(player, spell, gameId)

  for (const listener of reconnect) {
    listener()
  }

  flush()

  expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull()

  await settle(() => {
    useRelayStore.setState({ status: 'connected' })
  })
}

beforeEach(async () => {
  vi.stubGlobal('fetch', async () => {
    return Response.json([])
  })

  await i18n.changeLanguage('en')
  vi.useFakeTimers()
  useAccountStore.setState({ puuid: undefined })
  useRelayStore.setState({ code: '', error: null, lostReason: null, status: 'connected' })

  transport = createMockLcuTransport({
    [companionPickerDescriptor.path]: true,
    [disabledCompanionsDescriptor.path]: {},
    [inventory]: collection('Fox', 11),
    [LcuPaths.assetServing.summonerSpells]: Object.entries(spells).map(([name, id]) => {
      return { gameModes: ['ARAM'], id, name }
    }),
  })

  transport.onReconnect = (listener) => {
    reconnect.add(listener)

    return () => {
      reconnect.delete(listener)
    }
  }

  queueId = 450
  enter(A, 4)
  container = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  dispose?.()
  dispose = null

  transport.close()
  reconnect.clear()
  document.body.replaceChildren()

  if (vi.isFakeTimers()) {
    // Drain jsdom's 16.67ms RenderingScheduler timer so its handle resets to null before fake timers are torn down.
    vi.advanceTimersByTime(20)
  }

  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test.each(['pending', 'failed', 'same connection'])('inventory loaded before the first identity: %s', async (state) => {
  transport.setState(identity, null, 500)
  await open()
  await click('Tacticians')
  expect(find('About Fox')?.matches(':disabled')).toBe(false)
  expect(useAccountStore.getState().puuid).toBeUndefined()

  const { promise, resolve } = Promise.withResolvers<LcuResult>()
  const request = transport.request.bind(transport)
  let reads = 0

  transport.request = (path, method, body) => {
    if (path === identity && state === 'pending') {
      return Promise.resolve({ content: null, status: 500 })
    }

    if (path === inventory) {
      reads += 1

      return promise
    }

    return request(path, method, body)
  }

  if (state === 'same connection') {
    await settle(() => {
      transport.emitUpdate(identity, A)
    })

    expect(useAccountStore.getState().puuid).toBe(A.puuid)
    expect(find('About Fox')).toBeDefined()
    expect(reads).toBe(0)

    return
  }

  if (state === 'failed') {
    resolve({ content: null, status: 500 })
  }

  await switchTo(B, 21)

  if (state === 'pending') {
    expect(useAccountStore.getState().puuid).toBeUndefined()
    expect.soft(find('About Fox')).toBeUndefined()

    await settle(() => {
      transport.emitUpdate(identity, B)
    })
  }

  expect(useAccountStore.getState().puuid).toBe(B.puuid)
  expect(reads).toBeGreaterThan(0)
  expect.soft(find('About Fox')).toBeUndefined()
  expect.soft(find('Fox')).toBeUndefined()
  await click('Picks')
  expect.soft(find('Tactician: Fox')).toBeUndefined()

  const next = collection('Owl', 22)

  await click('Tacticians')

  if (state === 'failed') {
    transport.request = request
    transport.setState(inventory, next)
    await click('Retry')
  } else {
    resolve({ content: next, status: 200 })
    await settle()
  }

  expect(find('About Owl')).toBeDefined()
  expect(find('About Fox')).toBeUndefined()
})

function unselected(name: string) {
  return { ...collection(name, 11), selectedLoadoutItem: { itemId: 0 } }
}

test.each(['same', 'update', 'account', 'game', 'closed', 'removed', 'disabled'])(
  'a tactician info sheet after a real loss: %s',
  async (change) => {
    transport.setState(inventory, unselected('Fox'))
    await open()
    await click('Tacticians')
    await click('Fox')
    await click('About Fox')
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Fox')

    if (change === 'closed') {
      await click('Back')
    }

    const player = change === 'account' ? B : A
    const gameId = change === 'game' ? 11 : 10
    const game = Promise.withResolvers<LcuResult>()
    const items = Promise.withResolvers<LcuResult>()
    const request = transport.request.bind(transport)
    const reads = new Set<string>()
    const writes: unknown[] = []

    if (change === 'disabled') {
      transport.setState(disabledCompanionsDescriptor.path, { 450: { contentIds: ['Lynx'] } })
    }

    transport.request = (path, method, body) => {
      if (method && method !== 'GET') {
        writes.push({ body, method, path })
      }

      reads.add(path)

      if (path === LcuPaths.champSelect.session) {
        return game.promise
      }

      return path === inventory ? items.promise : request(path, method, body)
    }

    await switchTo(player, 4, gameId)
    expect(useAccountStore.getState().puuid).toBe(player.puuid)
    expect(reads.has(LcuPaths.champSelect.session)).toBe(true)
    expect(reads.has(inventory)).toBe(true)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(find('About Fox')).toBeUndefined()
    expect(find('Confirm')?.matches(':disabled')).toBe(true)
    expect(writes).toEqual([])
    game.resolve({ content: session(player, [4, 7], gameId), status: 200 })
    await settle()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(find('About Fox')).toBeUndefined()
    expect(find('Confirm')?.matches(':disabled')).toBe(true)

    if (change === 'update') {
      await settle(() => {
        transport.emitUpdate(inventory, unselected('Lynx'))
      })

      expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Lynx')
      items.resolve({ content: unselected('Fox'), status: 200 })
    } else {
      items.resolve({ content: change === 'removed' ? collection('Owl', 22) : unselected('Lynx'), status: 200 })
    }

    await settle()
    expect(document.body.textContent).not.toContain('Fox')
    expect(find('Save')).toBeUndefined()

    if (change === 'same' || change === 'update') {
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Lynx')
      await click('Back')
      expect(find('Lynx')?.getAttribute('aria-pressed')).toBe('true')
      expect(find('Confirm')?.matches(':disabled')).toBe(false)
    } else {
      expect(document.querySelector('[role="dialog"]')).toBeNull()

      if (change === 'removed') {
        expect(find('About Owl')).toBeDefined()

        await settle(() => {
          transport.emitUpdate(inventory, unselected('Lynx'))
        })

        expect(document.querySelector('[role="dialog"]')).toBeNull()
      }

      expect(find('Lynx')).toBeDefined()

      if (change === 'account' || change === 'game') {
        expect(find('Lynx')?.getAttribute('aria-pressed')).toBe('false')
        expect(find('Confirm')?.matches(':disabled')).toBe(true)
      }
    }

    expect(writes).toEqual([])
  },
)

test('a returned tactician draft needs a new account confirmation', async () => {
  transport.setState(inventory, unselected('Fox'))

  const request = vi.spyOn(transport, 'request')

  await open()
  await click('Tacticians')
  await click('Fox')
  await click('Confirm')

  const previous = find('Save')

  expect(previous).toBeDefined()
  await switchTo(A, 4)
  expect(find('Save')).toBeUndefined()
  expect(previous?.isConnected).toBe(false)
  previous?.click()
  await click('Confirm')
  expect(find('Save')).toBeDefined()

  expect(
    request.mock.calls.filter(([, method]) => {
      return method && method !== 'GET'
    }),
  ).toEqual([])
})

function picked() {
  return Object.keys(spells).filter((name) => {
    return find(name)?.getAttribute('aria-pressed') === 'true'
  })
}

test.each(['accepted', 'late success', 'late refusal', 'same', 'next game'])(
  'a confirmed pair belongs to its selection: %s',
  async (change) => {
    const first = Promise.withResolvers<LcuResult>()
    const writes: unknown[] = []
    const request = transport.request.bind(transport)

    transport.request = (path, method, body) => {
      if (method === 'PATCH' && path === selection) {
        writes.push(body)

        return writes.length === 1 ? first.promise : Promise.resolve({ content: null, status: 204 })
      }

      return request(path, method, body)
    }

    if (!change.startsWith('late')) {
      first.resolve({ content: null, status: 204 })
    }

    await open()
    await click('Spell')
    expect(picked()).toEqual(['Flash', 'Heal'])
    await click('Ghost')
    await click('Confirm')
    expect(writes).toEqual([{ spell1Id: 4, spell2Id: 6 }])
    expect(picked()).toEqual(['Flash', 'Ghost'])

    if (!change.startsWith('late')) {
      await settle(() => {
        transport.emitUpdate(LcuPaths.champSelect.session, session(A, [4, 6]))
      })
    }

    if (change === 'next game') {
      await switchTo(A, 21, 11)
    } else if (change !== 'same') {
      await switchTo(B, 21)
      expect(useAccountStore.getState().puuid).toBe(B.puuid)
    }

    expect.soft(picked()).toEqual(change === 'same' ? ['Flash', 'Ghost'] : ['Barrier', 'Heal'])
    await click('Mark')
    await click('Confirm')
    first.resolve({ content: null, status: change === 'late refusal' ? 409 : 204 })
    await settle()
    expect.soft(picked()).toEqual([change === 'same' ? 'Flash' : 'Barrier', 'Mark'])
    expect.soft(document.body.textContent).not.toContain('Something went wrong.')

    expect(writes).toEqual([
      { spell1Id: 4, spell2Id: 6 },
      { spell1Id: change === 'same' ? 4 : 21, spell2Id: 32 },
    ])
  },
)

async function acceptSpells() {
  const writes: unknown[] = []
  const request = transport.request.bind(transport)

  transport.request = (path, method, body) => {
    if (method === 'PATCH' && path === selection) {
      writes.push(body)

      return Promise.resolve({ content: null, status: 204 })
    }

    return request(path, method, body)
  }

  const client = await open()

  expect(useAccountStore.getState().puuid).toBe(A.puuid)
  await click('Spell')
  await click('Ghost')
  await click('Confirm')
  expect(writes).toEqual([{ spell1Id: 4, spell2Id: 6 }])
  expect(picked()).toEqual(['Flash', 'Ghost'])

  async function update(pair: [number, number]) {
    const next = session(A, pair)

    await settle(() => {
      transport.emitUpdate(champSelectSessionDescriptor.path, next)
    })

    expect(client.getQueryData(champSelectSessionDescriptor.queryKey)).toMatchObject({
      myTeam: [{ puuid: A.puuid, spell1Id: pair[0], spell2Id: pair[1] }],
    })
  }

  return { client, update, writes }
}

function expectExposed(node: Element) {
  expect(node.isConnected).toBe(true)
  expect(node.closest('[role="tabpanel"]')).not.toBeNull()
  expect(node.closest('[hidden], [inert], [aria-hidden="true"]')).toBeNull()

  for (let current: Element | null = node; current; current = current.parentElement) {
    const style = getComputedStyle(current)

    expect(style.display).not.toBe('none')
    expect(style.visibility).not.toBe('hidden')
    expect(style.opacity).not.toBe('0')
  }
}

function spellButton(name: string) {
  const button = find(name)

  if (!button) {
    throw new Error(`Missing ${name}`)
  }

  expectExposed(button)

  return button
}

function expectActiveTab(name: string) {
  expect(find(name)?.getAttribute('aria-selected')).toBe('true')
  expect(document.querySelector('[role="alert"], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')).toBeNull()
  expect(document.body.textContent).not.toContain("We've lost connection")
}

async function spellImages() {
  expectActiveTab('Picks')

  const images = ['Spell 1', 'Spell 2'].map((name) => {
    return spellButton(name).querySelector('img')
  })

  // Let FadeImage display the synthetic icons without fetching any art.
  await settle(() => {
    for (const image of images) {
      image?.dispatchEvent(new Event('load'))
    }
  })

  return images.map((image) => {
    if (image) {
      expectExposed(image)
    }

    return image?.src.split('/').at(-1)
  })
}

test('a recognized account waiting for its session cannot see the previous spell pair', async () => {
  const { client, update, writes } = await acceptSpells()

  await update([4, 6])

  const game = Promise.withResolvers<LcuResult>()
  const request = transport.request.bind(transport)
  let pending = false

  transport.request = (path, method, body) => {
    if (path === champSelectSessionDescriptor.path) {
      pending = true

      return game.promise
    }

    return request(path, method, body)
  }

  await switchTo(B, 21, 11)
  expect(pending).toBe(true)
  expect(useRelayStore.getState().status).toBe('connected')
  expect(useAccountStore.getState().puuid).toBe(B.puuid)

  expect(client.getQueryData(champSelectSessionDescriptor.queryKey)).toMatchObject({
    myTeam: [{ puuid: A.puuid, spell1Id: 4, spell2Id: 6 }],
  })

  expectActiveTab('Spell')
  spellButton('Flash')
  spellButton('Ghost')
  expect.soft(picked()).toEqual([])
  expect(find('Confirm')?.matches(':disabled')).toBe(true)
  await click('Picks')
  expect.soft(await spellImages()).toEqual([undefined, undefined])
  game.resolve({ content: session(B, [21, 7], 11), status: 200 })
  await settle()
  expect(await spellImages()).toEqual(['SummonerBarrier.png', 'SummonerHeal.png'])
  await click('Spell')
  expect(picked()).toEqual(['Barrier', 'Heal'])
  expect(writes).toEqual([{ spell1Id: 4, spell2Id: 6 }])
})

test('after a matching update the next spell change uses the client pair', async () => {
  const { update, writes } = await acceptSpells()

  await update([4, 6])
  expect(picked()).toEqual(['Flash', 'Ghost'])
  await update([21, 6])
  expect.soft(picked()).toEqual(['Barrier', 'Ghost'])
  await click('Mark')
  await click('Confirm')

  expect(writes).toEqual([
    { spell1Id: 4, spell2Id: 6 },
    { spell1Id: 21, spell2Id: 32 },
  ])
})

test('an unrelated update leaves the optimistic spell pair intact', async () => {
  const { client, writes } = await acceptSpells()
  const next = session(A, [4, 7])

  await settle(() => {
    transport.emitUpdate(champSelectSessionDescriptor.path, { ...next, timer: { ...next.timer, totalTimeInPhase: 5000 } })
  })

  expect(client.getQueryData(champSelectSessionDescriptor.queryKey)).toMatchObject({ timer: { totalTimeInPhase: 5000 } })
  await click('Picks')
  expect(await spellImages()).toEqual(['SummonerFlash.png', 'SummonerHaste.png'])
  await click('Spell')
  expect(picked()).toEqual(['Flash', 'Ghost'])
  expect(writes).toHaveLength(1)
})

function wheel(slot?: string) {
  return Object.fromEntries(
    EMOTE_SLOTS.map((key) => {
      return [key, { inventoryType: 'EMOTE', itemId: key === slot ? 14 : -1 }]
    }),
  )
}

async function pickEmote(arena: boolean) {
  queueId = arena ? 1700 : 450
  enter(A, 4)
  transport.setState(emoteButtonDescriptor.path, true)
  transport.setState(emotePanelDescriptor.path, true)
  transport.setState(emoteCatalogDescriptor.path, [{ itemId: 14, name: 'Wave', ownershipType: 'OWNED' }])
  transport.setState(LcuPaths.loadouts.account, [{ id: 'wheel', loadout: wheel() }])
  await open()
  await click('Emotes')

  if (arena) {
    await click('Reactions')
  }

  await click(arena ? 'Start: None' : 'Center: None')
  await click('Wave')
  expect(find('Wave')?.getAttribute('aria-pressed')).toBe('true')
}

test.each(['Center', 'Start'])('resumes an unconfirmed emote in %s only after verification', async (label) => {
  const arena = label === 'Start'
  const writes: unknown[] = []
  const request = transport.request.bind(transport)
  const target = LcuPaths.loadouts.loadout('wheel')
  const game = Promise.withResolvers<LcuResult>()
  let checking = false

  transport.request = (path, method, body) => {
    if (arena && checking && path === LcuPaths.champSelect.session) {
      return game.promise
    }

    if (checking && path === identity) {
      return Promise.resolve({ content: null, status: 500 })
    }

    if (method && method !== 'GET') {
      writes.push({ body, method, path })

      if (path === target && typeof body === 'object' && body && 'loadout' in body) {
        transport.setState(LcuPaths.loadouts.account, [{ id: 'wheel', loadout: body.loadout }])
      }

      return Promise.resolve({ content: null, status: 204 })
    }

    return request(path, method, body)
  }

  await pickEmote(arena)
  checking = true
  await switchTo(A, 4)
  expect(useAccountStore.getState().puuid).toBeUndefined()
  expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull()
  expect(find('Wave')).toBeUndefined()
  expect(find('Save')).toBeUndefined()
  checking = false

  await settle(() => {
    transport.emitUpdate(identity, A)
  })

  expect(useAccountStore.getState().puuid).toBe(A.puuid)

  if (arena) {
    expect(find('Wave')).toBeUndefined()
    game.resolve({ content: session(A, [4, 7]), status: 200 })
    await settle()
  }

  expect(find('Wave')?.getAttribute('aria-pressed')).toBe('true')
  await click('Confirm')
  expect(find(`${label}: Wave`)).toBeDefined()
  await click('Confirm')
  expect(find('Save')).toBeDefined()
  checking = true
  await switchTo(A, 4)
  expect(useAccountStore.getState().puuid).toBeUndefined()
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  expect(find('Confirm')?.matches(':disabled')).toBe(true)
  checking = false

  await settle(() => {
    transport.emitUpdate(identity, A)
  })

  expect(find('Save')).toBeUndefined()
  expect(writes).toEqual([])
  await click('Confirm')
  await click('Save')

  expect(writes).toEqual([
    { body: { loadout: wheel(arena ? 'EMOTES_START' : 'EMOTES_WHEEL_CENTER') }, method: 'PATCH', path: target },
  ])
})

test.each(['account', 'game'])('discards a provisional emote in another %s', async (change) => {
  await pickEmote(false)
  await switchTo(change === 'account' ? B : A, 4, change === 'account' ? 10 : 11)
  expect(find('Wave')).toBeUndefined()
  await click('Center: None')
  expect(find('Wave')?.getAttribute('aria-pressed')).toBe('false')
})

test('an immediate identity update is not proof that the cached game is current', async () => {
  const game = Promise.withResolvers<LcuResult>()
  const request = transport.request.bind(transport)

  await pickEmote(true)

  transport.request = (path, method, body) => {
    return path === LcuPaths.champSelect.session ? game.promise : request(path, method, body)
  }

  reconnect.add(() => {
    transport.emitUpdate(identity, A)
  })

  await switchTo(A, 4, 11)
  expect(useAccountStore.getState().puuid).toBe(A.puuid)
  expect(find('Wave')).toBeUndefined()
  game.resolve({ content: session(A, [4, 7], 11), status: 200 })
  await settle()
  expect(find('Wave')).toBeUndefined()
  expect(find('Center: None')).toBeDefined()
})

test('cannot confirm a provisional emote missing from the refreshed catalog', async () => {
  await pickEmote(false)
  transport.setState(emoteCatalogDescriptor.path, [])
  await switchTo(A, 4)
  expect(find('Wave')).toBeUndefined()
  expect(find('Confirm')?.matches(':disabled')).toBe(true)
  expect(find('Save')).toBeUndefined()
})

test('a stale read after reconnect cannot undo an earlier wheel update from the PC', async () => {
  const path = LcuPaths.loadouts.account
  const request = vi.spyOn(transport, 'request')

  await pickEmote(false)

  await settle(() => {
    transport.emitUpdate(path, [{ id: 'wheel', loadout: wheel('EMOTES_WHEEL_LEFT') }])
    transport.setState(path, [{ id: 'wheel', loadout: wheel() }])
  })

  await switchTo(A, 4)
  await click('Confirm')
  await click('Confirm')
  await click('Save')
  expect(document.body.textContent).toContain('This was changed on your PC.')
  expect(find('Left: Wave')).toBeDefined()

  expect(
    request.mock.calls.some(([, method]) => {
      return method === 'PATCH'
    }),
  ).toBe(false)
})
