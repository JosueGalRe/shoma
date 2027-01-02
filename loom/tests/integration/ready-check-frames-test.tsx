import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths, MobileOpcode } from '@shoma/protocol-contract'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { LcuTransport } from '@/core/relay/lcu-transport'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useRelayStore } from '@/core/state/relay-store'
import { initialUiStoreState, useUiStore } from '@/core/state/ui-store'
import { ConnectionLostModal } from '@/features/connect/components/connection-lost-modal'
import { ReadyCheckOverlay } from '@/features/ready-check/components/ready-check-overlay'
import { i18n } from '@/i18n'

import { MockRelayClient } from '../helpers/mock-relay-client'

const PATH = LcuPaths.matchmaking.readyCheck
const ACCEPT: [string, string] = ['readyCheck.accept', LcuPaths.matchmaking.readyCheckAccept]
const DECLINE: [string, string] = ['readyCheck.decline', LcuPaths.matchmaking.readyCheckDecline]
// As Conduit passes on the client's own errors, body included
const FAILURE: [number, unknown] = [500, { errorCode: 'RPC_ERROR', httpStatus: 500, message: 'internal error' }]
const MISSING: [number, unknown] = [404, { errorCode: 'RESOURCE_NOT_FOUND', httpStatus: 404, message: '' }]

let client: MockRelayClient
let transport: LcuTransport
let dispose: (() => void) | null = null
// The reads of the ready check not answered yet
let reads: number[] = []
let readCount = 0
let posts: string[] = []

function createMatch(timer: number, playerResponse = 'None') {
  return { playerResponse, state: 'InProgress', timer }
}

async function settle(ms = 30): Promise<void> {
  flush()
  await vi.advanceTimersByTimeAsync(ms)
  flush()
}

function respond(id: number, status: number, content: unknown): void {
  client.emitData([MobileOpcode.RESPONSE, id, status, content])
}

// The one asked for first, unless told the last
async function answer(status: number, content: unknown, which: 'first' | 'last' = 'first'): Promise<void> {
  const id = which === 'first' ? reads.shift() : reads.pop()

  if (id === undefined) {
    throw new Error('Nothing is being read')
  }

  respond(id, status, content)
  await settle()
}

async function tell(status: number, content: unknown): Promise<void> {
  client.emitData([MobileOpcode.UPDATE, PATH, status, content])
  await settle()
}

function Screen() {
  useLcuCacheClear()

  return (
    <>
      <ReadyCheckOverlay />

      <ConnectionLostModal />
    </>
  )
}

async function open(): Promise<void> {
  const container = document.createElement('div')
  const queryClient = new QueryClient()

  document.body.append(container)

  dispose = render(() => {
    return (
      <QueryClientProvider client={queryClient}>
        <RelayClientContext
          value={{
            client: () => {
              return null
            },
            state: () => {
              return RelayClientState.CONNECTED
            },
            transport: () => {
              return transport
            },
          }}
        >
          <Screen />
        </RelayClientContext>
      </QueryClientProvider>
    )
  }, container)

  await settle()
}

// Both reads of the start, then the match
async function openMatch(timer: number): Promise<void> {
  await open()
  await answer(...MISSING)
  await answer(...MISSING)
  await tell(200, createMatch(timer))
  await settle(300)
}

async function drop(ms = 300): Promise<void> {
  client.emitClose()
  useRelayStore.getState().lose('pc')
  reads = []
  await settle(ms)
}

async function comeBack(): Promise<void> {
  client.emitOpen()
  useRelayStore.getState().setConnected()
  await settle(100)
}

function findDialog(): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role="alertdialog"]')].find(({ textContent }) => {
    return textContent.includes(i18n.t('readyCheck.matchFound'))
  })
}

function findAnswer(key: string): HTMLButtonElement | undefined {
  return [...(findDialog()?.querySelectorAll('button') ?? [])].find(({ textContent }) => {
    return textContent === i18n.t(key)
  })
}

function isReady(key: string): boolean {
  const button = findAnswer(key)

  return button?.disabled === false && button.getAttribute('aria-disabled') !== 'true'
}

async function fire(target: Element | null | undefined, event: Event): Promise<void> {
  target?.dispatchEvent(event)
  flush()
}

async function press(target: Element | null | undefined): Promise<void> {
  await fire(target, new MouseEvent('pointerdown', { bubbles: true, cancelable: true, detail: 1 }))
}

async function letGo(target: Element | null | undefined): Promise<void> {
  await fire(target, new MouseEvent('pointerup', { bubbles: true, cancelable: true, detail: 1 }))
  await fire(target, new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
}

// A finger's click comes after a mouse's press of its own, which takes the focus unless it's prevented
async function liftFinger(target: HTMLElement | undefined): Promise<void> {
  const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1 })

  await fire(target, new MouseEvent('pointerup', { bubbles: true, cancelable: true, detail: 1 }))
  await fire(target, mouseDown)

  if (!mouseDown.defaultPrevented) {
    target?.focus()
    flush()
  }

  await fire(target, new MouseEvent('mouseup', { bubbles: true, cancelable: true, detail: 1 }))
  await fire(target, new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
}

// As the browser does: the key goes to whatever has the focus, and only a button clicks
async function pressEnter(): Promise<void> {
  const focused = document.activeElement

  await fire(focused, new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }))

  if (focused instanceof HTMLButtonElement && !focused.closest('[inert]')) {
    await fire(focused, new MouseEvent('click', { bubbles: true, cancelable: true }))
  }

  await settle()
}

async function choose(key: string): Promise<void> {
  findAnswer(key)?.focus()
  flush()
  await pressEnter()
}

// On neither answer: Enter sends nothing until one is chosen, and then only that
async function expectNewChoice([key, path]: [string, string]): Promise<void> {
  await pressEnter()
  expect(posts).toEqual([])
  expect(document.activeElement).toBe(findDialog())
  expect(isReady(key)).toBe(true)
  await choose(key)
  expect(posts).toEqual([path])
}

beforeEach(async () => {
  vi.useFakeTimers()
  await i18n.changeLanguage('en')
  reads = []
  readCount = 0
  posts = []
  client = new MockRelayClient()

  client.send = (payload: string) => {
    const frame: unknown = JSON.parse(payload)

    if (Array.isArray(frame) && frame[0] === MobileOpcode.REQUEST) {
      const [, id, path, method] = frame

      if (method === LcuHttpMethod.POST) {
        posts.push(path)

        queueMicrotask(() => {
          respond(id, 204, null)
        })
      } else if (path === PATH) {
        readCount += 1
        reads.push(id)
      } else {
        queueMicrotask(() => {
          respond(id, path === LcuPaths.gameflow.phase ? 200 : 404, path === LcuPaths.gameflow.phase ? 'ReadyCheck' : null)
        })
      }
    }

    return Promise.resolve()
  }

  transport = new LcuTransport(client)
  useUiStore.setState(initialUiStoreState)
  useRelayStore.setState({ code: '111111', error: null, lostReason: null, status: 'connected' })
})

afterEach(() => {
  dispose?.()
  dispose = null
  transport.close()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("the ready check's two reads as the app opens", () => {
  test.each<[string, [number, unknown], 'first' | 'last']>([
    ["a failure of the updates' one", FAILURE, 'last'],
    ["a failure of the query's", FAILURE, 'first'],
    ["an error with a match in it from the updates' one", [503, createMatch(9)], 'last'],
    ["an error with a match in it from the query's", [503, createMatch(9)], 'first'],
    ["part of a match from the updates' one", [200, { timer: 9 }], 'last'],
    ["part of a match from the query's", [200, { timer: 9 }], 'first'],
    ["nothing at all from the updates' one", [200, null], 'last'],
  ])('%s leaves the other', async (_name, failure, which) => {
    await open()
    expect(readCount).toBe(2)
    await answer(...failure, which)
    expect(findDialog()).toBeUndefined()
    await answer(200, createMatch(2))
    await settle(300)
    expect(isReady(ACCEPT[0])).toBe(true)
    // Another failure changes nothing
    await tell(...FAILURE)
    await tell(200, { timer: 5 })
    expect(isReady(ACCEPT[0])).toBe(true)
    await letGo(findAnswer(ACCEPT[0]))
    await settle()
    expect(posts).toEqual([ACCEPT[1]])
  })

  test('a good one, then a failure, keeps the match, until the client says it is gone', async () => {
    await open()
    await answer(200, createMatch(2))
    await answer(...FAILURE)
    await settle(300)
    expect(isReady(ACCEPT[0])).toBe(true)
    await tell(404, null)
    await settle(300)
    expect(findDialog()).toBeUndefined()
  })
})

describe('after a drop', () => {
  test('only a whole answer of the client confirms the match, and none cancels the read that brings it', async () => {
    await openMatch(3)
    await drop()
    await comeBack()
    expect(reads).toHaveLength(1)

    for (const [status, content] of [FAILURE, [200, { timer: 1 }], [200, null], [503, createMatch(1)]] as const) {
      // eslint-disable-next-line no-await-in-loop -- One after the other
      await tell(status, content)
      expect(isReady(ACCEPT[0])).toBe(false)
      // eslint-disable-next-line no-await-in-loop -- One after the other
      await choose(ACCEPT[0])
    }

    expect(posts).toEqual([])
    await answer(200, createMatch(1))
    await expectNewChoice(DECLINE)
  })

  test('a read that fails confirms nothing either', async () => {
    await openMatch(3)
    await drop()
    await comeBack()
    await answer(...FAILURE)
    await tell(200, { timer: 1 })
    expect(isReady(ACCEPT[0])).toBe(false)
    await choose(ACCEPT[0])
    expect(posts).toEqual([])
    await tell(200, createMatch(1))
    await expectNewChoice(ACCEPT)
  })

  test('that there is none closes it, and the next one opens as any other', async () => {
    await openMatch(3)
    await drop()
    await comeBack()
    await answer(...MISSING)
    await settle(300)
    expect(findDialog()).toBeUndefined()
    await tell(200, createMatch(0))
    await settle(300)
    expect(document.activeElement).toBe(findAnswer(ACCEPT[0]))
  })

  test('dropping again takes the focus off the answers, still without news', async () => {
    await openMatch(3)
    await drop()
    await comeBack()
    findAnswer(DECLINE[0])?.focus()
    flush()
    await drop()
    await comeBack()
    await settle(300)
    expect(document.activeElement).toBe(findDialog())
    expect(isReady(DECLINE[0])).toBe(false)
    await answer(200, createMatch(1))
    await expectNewChoice(DECLINE)
  })

  test("once the client's answers are over, neither button looks ready", async () => {
    await openMatch(3)
    await tell(200, { ...createMatch(4), state: 'StrangerNotReady' })
    expect([isReady(ACCEPT[0]), isReady(DECLINE[0])]).toEqual([false, false])
  })
})

describe('nobody tells of the match in time', { timeout: 15_000 }, () => {
  // Out of time, and waited on as long as it gets
  async function giveUp(): Promise<void> {
    await openMatch(9)
    findAnswer(DECLINE[0])?.focus()
    flush()
    await drop(2200)
    await comeBack()
    await settle(3600)
    expect(findDialog()).toBeUndefined()
  }

  test.each<[string, boolean, [string, string]]>([
    ['read', false, ACCEPT],
    ['told', false, DECLINE],
    ['read', true, DECLINE],
    ['told', true, ACCEPT],
  ])('%s late (dropped again: %s), it comes back on neither answer: %s', async (how, dropsAgain, choice) => {
    await giveUp()

    if (dropsAgain) {
      await drop()
      await comeBack()
      await settle(300)
      expect(findDialog()).toBeUndefined()
    }

    await (how === 'read' ? answer(200, createMatch(1)) : tell(200, createMatch(1)))

    await settle(300)
    await expectNewChoice(choice)
  })

  test('part of it does not bring it back, nor does a failure', async () => {
    await giveUp()
    await tell(200, { timer: 2 })
    await answer(503, createMatch(1))
    await settle(300)
    expect(findDialog()).toBeUndefined()
    expect(posts).toEqual([])
  })

  test('there being none, it never shows, and the next one opens as any other', async () => {
    await giveUp()

    let hasShown = false
    const observer = new MutationObserver(() => {
      hasShown ||= Boolean(findDialog())
    })

    observer.observe(document.body, { childList: true, subtree: true })
    await answer(...MISSING)
    await settle(300)
    observer.disconnect()
    expect(hasShown).toBe(false)
    await tell(200, createMatch(1))
    await settle(300)
    expect(document.activeElement).toBe(findAnswer(ACCEPT[0]))
  })
})

describe('a press', () => {
  test.each<[string, [string, string], 'pointer' | 'space']>([
    ['before', ACCEPT, 'pointer'],
    ['before', DECLINE, 'pointer'],
    ['before', DECLINE, 'space'],
    ['during', ACCEPT, 'pointer'],
    ['during', DECLINE, 'space'],
  ])('from %s the drop, let go after it, answers nothing, and the next one does: %s, %s', async (when, [key, path], how) => {
    const start = async () => {
      await (how === 'pointer'
        ? press(findAnswer(key))
        : fire(findAnswer(key), new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ' ' })))
    }

    await openMatch(3)

    if (when === 'before') {
      await start()
    }

    await drop()
    await comeBack()

    if (when === 'during') {
      await start()
    }

    await answer(200, createMatch(1))
    expect(isReady(key)).toBe(true)

    await (how === 'pointer'
      ? letGo(findAnswer(key))
      : fire(findAnswer(key), new MouseEvent('click', { bubbles: true, cancelable: true })))

    await settle()
    expect(posts).toEqual([])
    await press(findAnswer(key))
    await letGo(findAnswer(key))
    await settle()
    expect(posts).toEqual([path])
  })

  test.each([ACCEPT, DECLINE])(
    'of a finger, lifted after the drop, chooses nothing for the keyboard: %s',
    async (key, path) => {
      await openMatch(3)
      await press(findAnswer(key))
      await drop()
      await comeBack()
      await answer(200, createMatch(1))
      await liftFinger(findAnswer(key))
      await expectNewChoice([key, path])
    },
  )

  test.each([
    [ACCEPT, DECLINE],
    [DECLINE, ACCEPT],
    [DECLINE, DECLINE],
  ])('of a finger, lifted after the drop, leaves what the keyboard chose meanwhile: %s, %s', async ([key], [chosen, path]) => {
    await openMatch(3)
    await press(findAnswer(key))
    await drop()
    await comeBack()
    await answer(200, createMatch(1))
    findAnswer(chosen)?.focus()
    flush()
    await liftFinger(findAnswer(key))
    expect(posts).toEqual([])
    expect(document.activeElement).toBe(findAnswer(chosen))
    await pressEnter()
    expect(posts).toEqual([path])
  })

  test.each([ACCEPT, DECLINE])('of a finger after the drop answers: %s', async (key, path) => {
    await openMatch(3)
    await drop()
    await comeBack()
    await answer(200, createMatch(1))
    await press(findAnswer(key))
    await liftFinger(findAnswer(key))
    await settle()
    expect(posts).toEqual([path])
  })

  test('that a drop cut short takes nothing from a click of assistive technology', async () => {
    await openMatch(3)
    await press(findAnswer(DECLINE[0]))
    await drop()
    await comeBack()
    await answer(200, createMatch(1))
    await fire(findAnswer(DECLINE[0]), new MouseEvent('click', { bubbles: true, cancelable: true }))
    await settle()
    expect(posts).toEqual([DECLINE[1]])
  })

  test.each([0, 1])('of assistive technology, which is only a click (detail %i), answers at once', async (detail) => {
    await openMatch(3)
    await drop()
    await comeBack()
    await answer(200, createMatch(1))
    await fire(findAnswer(DECLINE[0]), new MouseEvent('click', { bubbles: true, cancelable: true, detail }))
    await settle()
    expect(posts).toEqual([DECLINE[1]])
  })
})
