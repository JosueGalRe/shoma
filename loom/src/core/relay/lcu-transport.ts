import {
  LcuHttpMethod,
  type LcuHttpMethodValue,
  type LcuObserver,
  LcuPaths,
  type LcuResult,
  MobileOpcode,
} from '@shoma/protocol-contract'
import { array, safeParse, unknown } from 'valibot'

import { createLogger } from '@/core/logger'

import { createPendingWrites } from './pending-writes'
import { type RelayClient, RelayClientDisconnectedError } from './relay-client'

type RelayClientLike = Pick<RelayClient, 'isConnected' | 'onData' | 'onOpen' | 'onClose' | 'send'>

const DEFAULT_REQUEST_TIMEOUT_MS = 10_000
const log = createLogger('lcu')
const relayLog = createLogger('relay')

type Unsubscribe = () => void
type MobileFrame = [number, ...unknown[]]

interface PendingRequest<TContent = unknown> {
  path: string
  reject(error: Error): void
  resolve(value: LcuResult<TContent>): void
  timeout: ReturnType<typeof setTimeout>
}

interface ObserverSubscription<TContent = unknown> {
  isUpdatesOnly: boolean
  notify(result: LcuResult<TContent>): void | Promise<void>
}

interface ObserverEntry<TContent = unknown> {
  handlers: Set<ObserverSubscription<TContent>>
  pattern: string
  // How many reads of what there is now were asked for, and the last one that's old news: later ones or updates came first
  asked: number
  settled: number
}

export interface LcuTransportOptions {
  requestTimeoutMs?: number
}

export class LcuTransportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LcuTransportError'
  }
}

export class LcuTransportTimeoutError extends LcuTransportError {
  constructor(path: string, timeoutMs: number) {
    super(`LCU request timed out after ${timeoutMs}ms: ${path}`)
    this.name = 'LcuTransportTimeoutError'
  }
}

class LcuTransportMalformedResponseError extends LcuTransportError {
  constructor() {
    super('LCU transport received a malformed response frame.')
    this.name = 'LcuTransportMalformedResponseError'
  }
}

const MobileFrameSchema = array(unknown())

function parseMobileFrame(payload: string): MobileFrame | null {
  try {
    const parsed = safeParse(MobileFrameSchema, JSON.parse(payload))

    if (!parsed.success) {
      return null
    }

    const [opcode, ...args] = parsed.output

    return typeof opcode === 'number' ? [opcode, ...args] : null
  } catch {
    return null
  }
}

function escapeRegexCharacter(character: string): string {
  return /[\\^$+?.()|[\]{}]/.test(character) ? `\\${character}` : character
}

export function pathToObservePattern(path: string): string {
  // eslint-disable-next-line unicorn/prefer-spread -- typescript/no-misused-spread rejects string spread here.
  const source = path
    .split('')
    .map((character) => {
      return character === '*' ? '.*' : escapeRegexCharacter(character)
    })
    .join('')

  return `^${source}$`
}

function matchesPattern(pattern: string, path: string): boolean {
  try {
    return new RegExp(pattern).test(path)
  } catch {
    return false
  }
}

export class LcuTransport {
  readonly #client: RelayClientLike
  readonly #requestTimeoutMs: number
  readonly #pendingRequests = new Map<number, PendingRequest>()
  readonly #writes = createPendingWrites()
  readonly #observers = new Map<string, ObserverEntry>()
  readonly #disconnectListeners = new Set<() => void>()
  readonly #reconnectListeners = new Set<() => void>()
  readonly #clientClosedListeners = new Set<() => void>()
  readonly #disposeData: Unsubscribe
  readonly #disposeOpen: Unsubscribe
  readonly #disposeClose: Unsubscribe

  #requestId = 0

  constructor(client: RelayClientLike, options: LcuTransportOptions = {}) {
    this.#client = client
    this.#requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS

    this.#disposeData = client.onData((payload) => {
      return this.#handlePayload(payload)
    })

    this.#disposeOpen = client.onOpen(() => {
      return this.#handleOpen()
    })

    this.#disposeClose = client.onClose(() => {
      return this.#handleClose()
    })
  }

  close(): void {
    this.#rejectPending(new RelayClientDisconnectedError())
    this.#observers.clear()
    this.#disconnectListeners.clear()
    this.#reconnectListeners.clear()
    this.#clientClosedListeners.clear()
    this.#disposeData()
    this.#disposeOpen()
    this.#disposeClose()
  }

  // What's on its way fails, and its answers are ignored. What hasn't left yet never does
  cancelPending(): void {
    this.#rejectPending(new LcuTransportError('LCU request cancelled.'))
  }

  get hasPendingWrites(): boolean {
    return this.#writes.count() > 0
  }

  onDisconnect(listener: () => void): Unsubscribe {
    this.#disconnectListeners.add(listener)

    return () => {
      return this.#disconnectListeners.delete(listener)
    }
  }

  // Conduit's notice that the League client closed, just before the relay drops
  onClientClosed(listener: () => void): Unsubscribe {
    this.#clientClosedListeners.add(listener)

    return () => {
      return this.#clientClosedListeners.delete(listener)
    }
  }

  onReconnect(listener: () => void): Unsubscribe {
    this.#reconnectListeners.add(listener)

    return () => {
      return this.#reconnectListeners.delete(listener)
    }
  }

  // eslint-disable-next-line max-params -- The local send guard must stay separate from the request body.
  async request<TContent = unknown>(
    path: string = LcuPaths.gameflow.session,
    method: LcuHttpMethodValue = LcuHttpMethod.GET,
    body?: unknown,
    shouldSend?: () => boolean,
  ): Promise<LcuResult<TContent>> {
    if (!this.#client.isConnected) {
      if (log.enabled()) {
        log.warn('Request while disconnected', () => {
          return { path }
        })
      }

      throw new RelayClientDisconnectedError()
    }

    const id = this.#requestId

    this.#requestId += 1

    if (log.enabled()) {
      log.debug(method === LcuHttpMethod.GET ? 'request' : 'mutation', () => {
        return { method, path }
      })
    }

    const request = new Promise<LcuResult<TContent>>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.#pendingRequests.delete(id)

        if (log.enabled()) {
          log.warn('timeout', () => {
            return { path, timeoutMs: this.#requestTimeoutMs }
          })
        }

        reject(new LcuTransportTimeoutError(path, this.#requestTimeoutMs))
      }, this.#requestTimeoutMs)

      const pendingRequest: PendingRequest<TContent> = {
        path,
        reject(error) {
          reject(error)
        },
        resolve(value) {
          resolve(value)
        },
        timeout,
      }

      this.#pendingRequests.set(id, pendingRequest)

      const frame =
        body !== undefined ? [MobileOpcode.REQUEST, id, path, method, body] : [MobileOpcode.REQUEST, id, path, method]

      const isWanted = () => {
        if (shouldSend?.() === false && this.#pendingRequests.delete(id)) {
          clearTimeout(timeout)
          reject(new LcuTransportError('LCU request no longer wanted.'))
        }

        return this.#pendingRequests.has(id)
      }

      this.#client.send(JSON.stringify(frame), isWanted).catch((error: unknown) => {
        this.#pendingRequests.delete(id)
        clearTimeout(timeout)

        if (log.enabled()) {
          log.error('Request send failed', () => {
            return { path }
          })
        }

        reject(error instanceof Error ? error : new LcuTransportError('Failed to send LCU request.'))
      })
    })

    return method === LcuHttpMethod.GET ? request : this.#writes.track(request)
  }

  // The client's updates, after what it has now, unless an update or a later read came first. Who takes over before that
  // Answer gets it too, as one screen subscribes before the last one leaves. With `isUpdatesOnly`, nothing but the updates
  async observe<TContent = unknown>(
    path: string,
    handler: LcuObserver<TContent>,
    { isUpdatesOnly = false }: { isUpdatesOnly?: boolean } = {},
  ): Promise<Unsubscribe> {
    const pattern = pathToObservePattern(path)
    const entry = this.#observers.get(path) ?? {
      asked: 0,
      handlers: new Set<ObserverSubscription<TContent>>(),
      pattern,
      settled: 0,
    }
    const subscription: ObserverSubscription<TContent> = {
      isUpdatesOnly,
      notify(result) {
        return handler(result)
      },
    }

    const isFirstHandler = entry.handlers.size === 0
    const needsSnapshot =
      !isUpdatesOnly &&
      [...entry.handlers].every((other) => {
        return other.isUpdatesOnly
      })

    entry.handlers.add(subscription)
    this.#observers.set(path, entry)

    if (this.#client.isConnected && isFirstHandler) {
      await this.#sendSubscribe(pattern)
    }

    if (needsSnapshot) {
      entry.asked += 1

      const order = entry.asked

      this.request<TContent>(path)
        .then((result) => {
          if (order <= entry.settled) {
            return
          }

          entry.settled = order

          entry.handlers.forEach((handlerEntry) => {
            if (!handlerEntry.isUpdatesOnly) {
              Promise.resolve(handlerEntry.notify(result)).catch(() => {})
            }
          })
        })
        .catch(() => {
          // Initial snapshots are opportunistic; live updates continue once subscribed.
        })
    }

    return () => {
      this.#unobserve(path, subscription).catch(() => {
        // Unsubscribe cleanup cannot be surfaced safely from React effect disposal.
      })
    }
  }

  async unobserve(path: string): Promise<void> {
    const entry = this.#observers.get(path)

    if (!entry) {
      return
    }

    this.#observers.delete(path)

    if (this.#client.isConnected) {
      await this.#sendUnsubscribe(entry.pattern)
    }
  }

  #handlePayload(payload: string): void {
    const frame = parseMobileFrame(payload)

    if (!frame) {
      return
    }

    if (frame[0] === MobileOpcode.RESPONSE) {
      this.#handleResponse(frame)

      return
    }

    if (frame[0] === MobileOpcode.UPDATE) {
      this.#handleUpdate(frame)

      return
    }

    if (frame[0] === MobileOpcode.CLIENT_CLOSED) {
      relayLog.info('CLIENT_CLOSED')

      this.#clientClosedListeners.forEach((listener) => {
        return listener()
      })
    }
  }

  #handleOpen(): void {
    this.#resubscribe().catch(() => {
      this.#handleClose()
    })

    this.#reconnectListeners.forEach((listener) => {
      return listener()
    })
  }

  #handleClose(): void {
    this.#rejectPending(new RelayClientDisconnectedError())

    this.#disconnectListeners.forEach((listener) => {
      return listener()
    })
  }

  #handleResponse(frame: MobileFrame): void {
    const [, id, status, content] = frame

    if (typeof id !== 'number') {
      return
    }

    const pending = this.#pendingRequests.get(id)

    if (!pending) {
      log.warn('Response for unknown request')

      return
    }

    this.#pendingRequests.delete(id)
    clearTimeout(pending.timeout)

    if (typeof status !== 'number') {
      if (log.enabled()) {
        log.warn('Malformed response', () => {
          return { path: pending.path }
        })
      }

      pending.reject(new LcuTransportMalformedResponseError())

      return
    }

    if (log.enabled()) {
      const level = status < 200 || status >= 300 ? 'warn' : 'debug'

      log[level]('response', () => {
        return { path: pending.path, status }
      })
    }

    pending.resolve({ content, status })
  }

  #handleUpdate(frame: MobileFrame): void {
    const [, path, status, content] = frame

    if (typeof path !== 'string' || typeof status !== 'number') {
      return
    }

    if (log.enabled()) {
      log.debug('update', () => {
        return { path, status }
      })
    }

    this.#observers.forEach((entry) => {
      if (!matchesPattern(entry.pattern, path)) {
        return
      }

      entry.settled = entry.asked

      entry.handlers.forEach((handler) => {
        Promise.resolve(handler.notify({ content, status })).catch(() => {
          // Observer failures stay isolated from transport dispatch.
        })
      })
    })
  }

  async #resubscribe(): Promise<void> {
    for (const entry of this.#observers.values()) {
      await this.#sendSubscribe(entry.pattern)
    }
  }

  async #unobserve(path: string, handler: ObserverSubscription): Promise<void> {
    const entry = this.#observers.get(path)

    if (!entry) {
      return
    }

    entry.handlers.delete(handler)

    if (entry.handlers.size > 0) {
      return
    }

    this.#observers.delete(path)

    if (this.#client.isConnected) {
      await this.#sendUnsubscribe(entry.pattern)
    }
  }

  async #sendSubscribe(pattern: string): Promise<void> {
    await this.#client.send(JSON.stringify([MobileOpcode.SUBSCRIBE, pattern]))
  }

  async #sendUnsubscribe(pattern: string): Promise<void> {
    await this.#client.send(JSON.stringify([MobileOpcode.UNSUBSCRIBE, pattern]))
  }

  #rejectPending(error: Error): void {
    this.#pendingRequests.forEach((pending) => {
      clearTimeout(pending.timeout)
      pending.reject(error)
    })

    this.#pendingRequests.clear()
  }
}

export function createLCUTransport(client: RelayClientLike, options?: LcuTransportOptions): LcuTransport {
  return new LcuTransport(client, options)
}
