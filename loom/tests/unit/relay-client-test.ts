import { MobileOpcode, RelayErrorCode, RelayOpcode } from '@shoma/protocol-contract'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { useDebugMode } from '@/core/debug'
import { clearLogs, formatLogs } from '@/core/logger'
import {
  isFatalRelayClientState,
  RelayClient,
  RelayClientDisconnectedError,
  RelayClientState,
} from '@/core/relay/relay-client'
import {
  base64ToBuffer,
  bufferToBase64,
  bufferToUtf8,
  parseEncryptedPayload,
  utf8ToBuffer,
} from '@/core/relay/relay-crypto-utils'
import { getDeviceId } from '@/core/relay/relay-device-utils'
import { isRecord } from '@/lib/type-guards'

import type { RelayClientOptions, WebSocketLike } from '@/core/relay/relay-client-types'

class FakeWebSocket implements WebSocketLike {
  static instances: FakeWebSocket[] = []

  readonly url: string
  readyState: number = WebSocket.CONNECTING
  readonly sent: string[] = []
  sendImpl: ((data: string) => void) | null = null

  readonly close = vi.fn(() => {
    if (this.readyState !== WebSocket.CLOSED) {
      this.readyState = WebSocket.CLOSED
    }

    for (const resolve of this.#closeWaiters.splice(0)) {
      resolve()
    }
  })

  readonly #listeners = {
    close: new Set<() => void>(),
    error: new Set<() => void>(),
    message: new Set<(event: MessageEvent<string>) => void>(),
    open: new Set<() => void>(),
  }

  readonly #closeWaiters: (() => void)[] = []
  readonly #sendWaiters: { count: number; resolve: () => void }[] = []

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  addEventListener(
    ...args:
      | [type: 'message', listener: (event: MessageEvent<string>) => void]
      | [type: 'open' | 'close' | 'error', listener: () => void]
  ): void {
    if (args[0] === 'message') {
      this.#listeners.message.add(args[1])

      return
    }

    this.#listeners[args[0]].add(args[1])
  }

  removeEventListener(
    ...args:
      | [type: 'message', listener: (event: MessageEvent<string>) => void]
      | [type: 'open' | 'close' | 'error', listener: () => void]
  ): void {
    if (args[0] === 'message') {
      this.#listeners.message.delete(args[1])

      return
    }

    this.#listeners[args[0]].delete(args[1])
  }

  send(data: string): void {
    this.sent.push(data)
    this.sendImpl?.(data)

    for (let index = this.#sendWaiters.length - 1; index >= 0; index -= 1) {
      const waiter = this.#sendWaiters[index]

      if (waiter && this.sent.length >= waiter.count) {
        this.#sendWaiters.splice(index, 1)
        waiter.resolve()
      }
    }
  }

  listenerCount(type: 'close' | 'error' | 'message' | 'open'): number {
    return this.#listeners[type].size
  }

  emitOpen(): void {
    this.readyState = WebSocket.OPEN

    this.#listeners.open.forEach((listener) => {
      listener()
    })
  }

  emitMessage(data: string): void {
    const event = new MessageEvent<string>('message', { data })

    this.#listeners.message.forEach((listener) => {
      listener(event)
    })
  }

  emitFrame(frame: unknown[]): void {
    this.emitMessage(JSON.stringify(frame))
  }

  emitClose(): void {
    this.readyState = WebSocket.CLOSED

    this.#listeners.close.forEach((listener) => {
      listener()
    })
  }

  emitError(): void {
    this.#listeners.error.forEach((listener) => {
      listener()
    })
  }

  waitForClose(): Promise<void> {
    if (this.close.mock.calls.length > 0) {
      return Promise.resolve()
    }

    return new Promise((resolve) => {
      this.#closeWaiters.push(resolve)
    })
  }

  waitForSent(count: number): Promise<void> {
    if (this.sent.length >= count) {
      return Promise.resolve()
    }

    return new Promise((resolve) => {
      this.#sendWaiters.push({ count, resolve })
    })
  }
}

interface DecryptedIdentity {
  browser: string
  device: string
  identity: string
  secret: string
}

let rsaPublicKeyPem = ''
let rsaPrivateKey: CryptoKey
let activeClients: RelayClient[] = []

function latestSocket(): FakeWebSocket {
  const socket = FakeWebSocket.instances.at(-1)

  if (!socket) {
    throw new Error('Expected at least one FakeWebSocket instance.')
  }

  return socket
}

function createClient(overrides: Partial<RelayClientOptions> = {}): RelayClient {
  const client = new RelayClient({
    WebSocketImpl: FakeWebSocket,
    code: '654321',
    wsBaseUrl: 'ws://relay.test:51001',
    ...overrides,
  })

  activeClients.push(client)

  return client
}

function parseJsonArray(raw: string): unknown[] {
  const parsed: unknown = JSON.parse(raw)

  if (!Array.isArray(parsed)) {
    throw new Error('Expected JSON array frame.')
  }

  return parsed
}

async function decryptSecretFrame(rawFrame: string): Promise<{
  aesKey: CryptoKey
  identity: DecryptedIdentity
  secretByteLength: number
}> {
  const [opcode, inner] = parseJsonArray(rawFrame)

  expect(opcode).toBe(RelayOpcode.SEND)
  expect(Array.isArray(inner)).toBe(true)

  if (!Array.isArray(inner) || typeof inner[1] !== 'string') {
    throw new Error('Expected [MobileOpcode.SECRET, encryptedIdentity] payload.')
  }

  expect(inner[0]).toBe(MobileOpcode.SECRET)

  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'RSA-OAEP' },
    rsaPrivateKey,
    base64ToBuffer(inner[1]),
  )
  const parsed: unknown = JSON.parse(bufferToUtf8(decrypted))

  if (
    !isRecord(parsed) ||
    typeof parsed.browser !== 'string' ||
    typeof parsed.device !== 'string' ||
    typeof parsed.identity !== 'string' ||
    typeof parsed.secret !== 'string'
  ) {
    throw new Error('Decrypted identity did not match expected shape.')
  }

  const secretBuffer = base64ToBuffer(parsed.secret)
  const aesKey = await globalThis.crypto.subtle.importKey('raw', secretBuffer, { name: 'AES-CBC' }, false, [
    'encrypt',
    'decrypt',
  ])

  return {
    aesKey,
    identity: {
      browser: parsed.browser,
      device: parsed.device,
      identity: parsed.identity,
      secret: parsed.secret,
    },
    secretByteLength: secretBuffer.byteLength,
  }
}

async function encryptPayload(aesKey: CryptoKey, plaintext: string): Promise<string> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(16))
  const encrypted = await globalThis.crypto.subtle.encrypt({ iv, name: 'AES-CBC' }, aesKey, utf8ToBuffer(plaintext))

  return `${bufferToBase64(iv.buffer)}:${bufferToBase64(encrypted)}`
}

async function decryptSendFrame(aesKey: CryptoKey, rawFrame: string): Promise<string> {
  const [opcode, payload] = parseJsonArray(rawFrame)

  expect(opcode).toBe(RelayOpcode.SEND)

  if (typeof payload !== 'string') {
    throw new Error('Expected encrypted string payload in SEND frame.')
  }

  const parsed = parseEncryptedPayload(payload)

  if (!parsed) {
    throw new Error('Expected iv:ciphertext format in SEND frame.')
  }

  const decrypted = await globalThis.crypto.subtle.decrypt(
    { iv: new Uint8Array(base64ToBuffer(parsed.iv)), name: 'AES-CBC' },
    aesKey,
    base64ToBuffer(parsed.encrypted),
  )

  return bufferToUtf8(decrypted)
}

async function completeHandshake(socket: FakeWebSocket): Promise<{
  aesKey: CryptoKey
  identity: DecryptedIdentity
  secretByteLength: number
}> {
  if (socket.readyState !== WebSocket.OPEN) {
    socket.emitOpen()
  }

  socket.emitFrame([RelayOpcode.CONNECT_PUBKEY, rsaPublicKeyPem])
  await socket.waitForSent(2)

  const secretFrame = socket.sent[1]

  if (!secretFrame) {
    throw new Error('Expected SECRET frame to be sent.')
  }

  const result = await decryptSecretFrame(secretFrame)

  socket.emitFrame([RelayOpcode.RECEIVE, [MobileOpcode.SECRET_RESPONSE, true]])

  return result
}

interface AsyncGate {
  readonly entered: Promise<void>
  readonly settled: Promise<void>
  reject: (error: Error) => void
  release: () => void
  wrap: <T>(run: () => Promise<T>) => Promise<T>
}

function createAsyncGate(): AsyncGate {
  const entered = Promise.withResolvers<void>()
  const gate = Promise.withResolvers<void>()
  const settled = Promise.withResolvers<void>()

  return {
    entered: entered.promise,
    reject: (error) => {
      gate.reject(error)
    },
    release: () => {
      gate.resolve()
    },
    settled: settled.promise,
    wrap: async <T>(run: () => Promise<T>): Promise<T> => {
      entered.resolve()

      try {
        await gate.promise

        return await run()
      } finally {
        settled.resolve()
      }
    },
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 8; index += 1) {
    await Promise.resolve()
  }
}

describe('RelayClient', () => {
  beforeAll(async () => {
    const keys = await globalThis.crypto.subtle.generateKey(
      { hash: 'SHA-1', modulusLength: 2048, name: 'RSA-OAEP', publicExponent: new Uint8Array([1, 0, 1]) },
      true,
      ['encrypt', 'decrypt'],
    )
    const spki = bufferToBase64(await globalThis.crypto.subtle.exportKey('spki', keys.publicKey))
    const lines = spki.match(/.{1,64}/g) ?? [spki]

    rsaPublicKeyPem = `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----`
    rsaPrivateKey = keys.privateKey
  })

  beforeEach(() => {
    FakeWebSocket.instances = []
    activeClients = []
  })

  afterEach(() => {
    activeClients.forEach((client) => {
      client.close()
    })
    activeClients = []
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe('E2EE handshake and frame validation', () => {
    it('records socket lifecycle and known errors without pairing data or arbitrary relay text', () => {
      for (const level of ['debug', 'info', 'warn'] as const) {
        vi.spyOn(console, level).mockImplementation(() => {})
      }
      const [, toggle] = useDebugMode()
      toggle()
      try {
        for (const code of [RelayErrorCode.INVALID_TOKEN, 'private-code']) {
          const client = createClient({ autoConnect: true })
          const socket = latestSocket()
          socket.emitOpen()
          socket.emitFrame([RelayOpcode.ERROR, { code, message: 'private-message' }])
          socket.emitClose()
          client.close()
        }

        const logs = formatLogs()
        expect(logs).toContain('Socket open')
        expect(logs).toContain(RelayErrorCode.INVALID_TOKEN)
        expect(logs).toContain('Connection closed')
        expect(logs).not.toMatch(/654321|private|relay\.test/)
      } finally {
        toggle()
        clearLogs()
      }
    })

    it('completes CONNECT -> CONNECT_PUBKEY -> SECRET -> SECRET_RESPONSE: true -> CONNECTED with heartbeat', async () => {
      vi.useFakeTimers()

      const states: RelayClientState[] = []
      const onOpenOption = vi.fn()
      const onOpenListener = vi.fn()
      const client = createClient({
        code: '987654',
        heartbeatIntervalMs: 5000,
        onOpen: onOpenOption,
        onStateChange: (state) => {
          states.push(state)
        },
      })

      client.onOpen(onOpenListener)
      client.connect()

      const socket = latestSocket()

      expect(socket.url).toBe('ws://relay.test:51001/mobile')
      expect(client.state).toBe(RelayClientState.CONNECTING)
      expect(client.isConnected).toBe(false)

      const { aesKey, identity, secretByteLength } = await completeHandshake(socket)

      expect(parseJsonArray(socket.sent[0] ?? '')).toEqual([RelayOpcode.CONNECT, '987654'])
      expect(secretByteLength).toBe(32)
      expect(identity.identity).toBe(getDeviceId())
      expect(identity.browser.length).toBeGreaterThan(0)
      expect(identity.device.length).toBeGreaterThan(0)
      expect(states).toEqual([RelayClientState.CONNECTING, RelayClientState.HANDSHAKING, RelayClientState.CONNECTED])
      expect(client.isConnected).toBe(true)
      expect(onOpenOption).toHaveBeenCalledTimes(1)
      expect(onOpenListener).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(5000)
      await socket.waitForSent(3)

      const heartbeatPayload = await decryptSendFrame(aesKey, socket.sent[2] ?? '')

      expect(parseJsonArray(heartbeatPayload)).toEqual([MobileOpcode.VERSION])
    })

    it('supports autoConnect and ignores duplicate connect() calls while connecting or open', async () => {
      const client = createClient({ autoConnect: true })

      expect(FakeWebSocket.instances).toHaveLength(1)
      expect(client.state).toBe(RelayClientState.CONNECTING)

      client.connect()
      expect(FakeWebSocket.instances).toHaveLength(1)

      await completeHandshake(latestSocket())

      client.connect()
      expect(FakeWebSocket.instances).toHaveLength(1)
    })

    it('transitions to FAILED_DESKTOP_DENIED and closes socket when SECRET_RESPONSE is false', async () => {
      const states: RelayClientState[] = []
      const onOpen = vi.fn()
      const client = createClient({
        onOpen,
        onStateChange: (state) => {
          states.push(state)
        },
      })

      client.connect()

      const socket = latestSocket()

      socket.emitOpen()
      socket.emitFrame([RelayOpcode.CONNECT_PUBKEY, rsaPublicKeyPem])
      await socket.waitForSent(2)

      socket.emitFrame([RelayOpcode.RECEIVE, [MobileOpcode.SECRET_RESPONSE, false]])

      expect(states).toEqual([
        RelayClientState.CONNECTING,
        RelayClientState.HANDSHAKING,
        RelayClientState.FAILED_DESKTOP_DENIED,
      ])
      expect(client.isConnected).toBe(false)
      expect(onOpen).not.toHaveBeenCalled()
      expect(socket.close).toHaveBeenCalledTimes(1)
    })

    it('transitions to FAILED_NO_DESKTOP and closes socket on invalid CONNECT_PUBKEY payload', async () => {
      const states: RelayClientState[] = []
      const client = createClient({
        onStateChange: (state) => {
          states.push(state)
        },
      })

      client.connect()

      const socket = latestSocket()

      const closed = socket.waitForClose()

      socket.emitOpen()
      socket.emitFrame([RelayOpcode.CONNECT_PUBKEY, 12345])
      await closed

      expect(states).toEqual([RelayClientState.CONNECTING, RelayClientState.FAILED_NO_DESKTOP])
      expect(socket.close).toHaveBeenCalledTimes(1)
    })

    it('transitions to FAILED_NO_DESKTOP and closes socket on invalid ERROR frame payload', async () => {
      const states: RelayClientState[] = []
      const client = createClient({
        onStateChange: (state) => {
          states.push(state)
        },
      })

      client.connect()

      const socket = latestSocket()
      const closed = socket.waitForClose()

      socket.emitOpen()
      socket.emitFrame([RelayOpcode.ERROR, { missingCode: true }])
      await closed

      expect(states).toEqual([RelayClientState.CONNECTING, RelayClientState.FAILED_NO_DESKTOP])
      expect(socket.close).toHaveBeenCalledTimes(1)
    })

    it('ignores unparseable or non-frame messages and handles socket error events only before connected', async () => {
      const states: RelayClientState[] = []
      const client = createClient({
        onStateChange: (state) => {
          states.push(state)
        },
      })

      client.connect()

      const socket = latestSocket()

      socket.emitMessage('not json')
      socket.emitMessage('{}')
      socket.emitMessage(JSON.stringify(['non-numeric-opcode']))
      await flushMicrotasks()

      expect(states).toEqual([RelayClientState.CONNECTING])
      expect(socket.close).not.toHaveBeenCalled()

      await completeHandshake(socket)
      socket.emitError()
      expect(client.state).toBe(RelayClientState.CONNECTED)

      const secondClient = createClient()

      secondClient.connect()
      latestSocket().emitError()
      expect(secondClient.state).toBe(RelayClientState.FAILED_NO_DESKTOP)
    })
  })

  describe('send() encryption and guards', () => {
    it('encrypts outbound payloads with AES-CBC and decrypts to original text', async () => {
      const client = createClient()

      client.connect()

      const socket = latestSocket()
      const { aesKey } = await completeHandshake(socket)

      const payload = JSON.stringify([MobileOpcode.REQUEST, 'req-1', '/lol-summoner/v1/current-summoner', 'GET'])

      await client.send(payload)

      expect(socket.sent).toHaveLength(3)
      await expect(decryptSendFrame(aesKey, socket.sent[2] ?? '')).resolves.toBe(payload)
    })

    it('throws RelayClientDisconnectedError when not connected', async () => {
      const client = createClient()

      await expect(client.send('hello')).rejects.toBeInstanceOf(RelayClientDisconnectedError)

      client.connect()

      const socket = latestSocket()

      socket.emitOpen()
      await expect(client.send('hello')).rejects.toBeInstanceOf(RelayClientDisconnectedError)
    })

    it('skips socket.send when isWanted() returns false right before sending', async () => {
      const client = createClient()

      client.connect()

      const socket = latestSocket()

      await completeHandshake(socket)

      const countBefore = socket.sent.length
      const encrypt = globalThis.crypto.subtle.encrypt.bind(globalThis.crypto.subtle)
      const encryptGate = createAsyncGate()

      vi.spyOn(globalThis.crypto.subtle, 'encrypt').mockImplementationOnce((...args) => {
        return encryptGate.wrap(() => {
          return encrypt(...args)
        })
      })

      let wanted = true
      const sendPromise = client.send('cancelled-payload', () => {
        return wanted
      })

      await encryptGate.entered
      wanted = false
      encryptGate.release()

      await expect(sendPromise).resolves.toBeUndefined()
      expect(socket.sent).toHaveLength(countBefore)
    })

    it('rejects with RelayClientDisconnectedError if socket changes while crypto.subtle.encrypt is pending', async () => {
      vi.useFakeTimers()

      const client = createClient({ reconnectBaseDelayMs: 50, reconnectMaxDelayMs: 50 })

      client.connect()

      const firstSocket = latestSocket()

      await completeHandshake(firstSocket)

      const encrypt = globalThis.crypto.subtle.encrypt.bind(globalThis.crypto.subtle)
      const encryptGate = createAsyncGate()

      vi.spyOn(globalThis.crypto.subtle, 'encrypt').mockImplementationOnce((...args) => {
        return encryptGate.wrap(() => {
          return encrypt(...args)
        })
      })

      const sendPromise = client.send('stale-payload').then(
        () => {
          return 'sent'
        },
        (error: unknown) => {
          return error
        },
      )

      await encryptGate.entered
      firstSocket.emitClose()
      await vi.advanceTimersByTimeAsync(50)

      const secondSocket = latestSocket()

      expect(secondSocket).not.toBe(firstSocket)
      await completeHandshake(secondSocket)

      const sentOnFirst = firstSocket.sent.length
      const sentOnSecond = secondSocket.sent.length

      encryptGate.release()

      await expect(sendPromise).resolves.toBeInstanceOf(RelayClientDisconnectedError)
      expect(firstSocket.sent).toHaveLength(sentOnFirst)
      expect(secondSocket.sent).toHaveLength(sentOnSecond)
    })
  })

  describe('incoming RECEIVE decryption and guards', () => {
    it('decrypts valid AES-CBC payloads and delivers to option and subscribed listeners', async () => {
      const optionPayloads: string[] = []
      const listenerPayloads: string[] = []
      const client = createClient({
        onData: (payload) => {
          optionPayloads.push(payload)
        },
      })
      const unsubscribe = client.onData((payload) => {
        listenerPayloads.push(payload)
      })

      client.connect()

      const socket = latestSocket()
      const { aesKey } = await completeHandshake(socket)

      const firstMessage = JSON.stringify([MobileOpcode.UPDATE, '/lol-gameflow/v1/gameflow-phase', 200, 'Lobby'])
      const firstDelivered = new Promise<void>((resolve) => {
        const stop = client.onData(() => {
          stop()
          resolve()
        })
      })

      socket.emitFrame([RelayOpcode.RECEIVE, await encryptPayload(aesKey, firstMessage)])
      await firstDelivered

      expect(optionPayloads).toEqual([firstMessage])
      expect(listenerPayloads).toEqual([firstMessage])

      unsubscribe()

      const secondMessage = JSON.stringify([MobileOpcode.VERSION_RESPONSE, '1.0.0', 'Conduit'])
      const secondDelivered = new Promise<void>((resolve) => {
        const stop = client.onData(() => {
          stop()
          resolve()
        })
      })

      socket.emitFrame([RelayOpcode.RECEIVE, await encryptPayload(aesKey, secondMessage)])
      await secondDelivered

      expect(optionPayloads).toEqual([firstMessage, secondMessage])
      expect(listenerPayloads).toEqual([firstMessage])
    })

    it('ignores malformed and non-string RECEIVE payloads without disconnecting', async () => {
      const onData = vi.fn()
      const client = createClient({ onData })

      client.connect()

      const socket = latestSocket()

      // Non-SECRET_RESPONSE before encryption is ignored
      socket.emitOpen()
      socket.emitFrame([RelayOpcode.RECEIVE, [MobileOpcode.VERSION_RESPONSE, '1.0']])

      await completeHandshake(socket)

      const decryptSpy = vi.spyOn(globalThis.crypto.subtle, 'decrypt')

      socket.emitFrame([RelayOpcode.RECEIVE, { unexpected: true }])
      socket.emitFrame([RelayOpcode.RECEIVE, [1, 2, 3]])
      socket.emitFrame([RelayOpcode.RECEIVE, 'missing-separator'])
      socket.emitFrame([RelayOpcode.RECEIVE, ':missing-iv'])
      socket.emitFrame([RelayOpcode.RECEIVE, 'missing-ciphertext:'])
      await flushMicrotasks()

      expect(decryptSpy).not.toHaveBeenCalled()
      expect(onData).not.toHaveBeenCalled()
      expect(client.state).toBe(RelayClientState.CONNECTED)
      expect(socket.close).not.toHaveBeenCalled()
    })

    it('drops stale decrypted RECEIVE frames if #sharedKey changed before decrypt resolved', async () => {
      vi.useFakeTimers()

      const received: string[] = []
      const client = createClient({
        onData: (payload) => {
          received.push(payload)
        },
        reconnectBaseDelayMs: 50,
        reconnectMaxDelayMs: 50,
      })

      client.connect()

      const firstSocket = latestSocket()
      const { aesKey: firstKey } = await completeHandshake(firstSocket)
      const staleEncrypted = await encryptPayload(firstKey, 'stale-message')

      const decrypt = globalThis.crypto.subtle.decrypt.bind(globalThis.crypto.subtle)
      const decryptGate = createAsyncGate()

      vi.spyOn(globalThis.crypto.subtle, 'decrypt').mockImplementationOnce((...args) => {
        return decryptGate.wrap(() => {
          return decrypt(...args)
        })
      })

      firstSocket.emitFrame([RelayOpcode.RECEIVE, staleEncrypted])
      await decryptGate.entered
      firstSocket.emitClose()

      await vi.advanceTimersByTimeAsync(50)

      const secondSocket = latestSocket()
      const { aesKey: secondKey } = await completeHandshake(secondSocket)

      decryptGate.release()
      await decryptGate.settled
      await flushMicrotasks()

      expect(received).toEqual([])

      const freshDelivered = new Promise<void>((resolve) => {
        const stop = client.onData(() => {
          stop()
          resolve()
        })
      })

      secondSocket.emitFrame([RelayOpcode.RECEIVE, await encryptPayload(secondKey, 'fresh-message')])
      await freshDelivered

      expect(received).toEqual(['fresh-message'])
    })

    it('still delivers an in-flight last RECEIVE notice after its own socket closes when no new connection started', async () => {
      const received: string[] = []
      const client = createClient({
        autoReconnect: false,
        onData: (payload) => {
          received.push(payload)
        },
      })

      client.connect()

      const socket = latestSocket()
      const { aesKey } = await completeHandshake(socket)
      const finalNotice = JSON.stringify([MobileOpcode.CLIENT_CLOSED])
      const encrypted = await encryptPayload(aesKey, finalNotice)

      const decrypt = globalThis.crypto.subtle.decrypt.bind(globalThis.crypto.subtle)
      const decryptGate = createAsyncGate()

      vi.spyOn(globalThis.crypto.subtle, 'decrypt').mockImplementationOnce((...args) => {
        return decryptGate.wrap(() => {
          return decrypt(...args)
        })
      })

      const delivered = new Promise<void>((resolve) => {
        const stop = client.onData(() => {
          stop()
          resolve()
        })
      })

      socket.emitFrame([RelayOpcode.RECEIVE, encrypted])
      await decryptGate.entered
      socket.emitClose()
      decryptGate.release()

      await delivered
      expect(received).toEqual([finalNotice])
    })
  })

  describe('reconnect, timeout, and heartbeat lifecycle', () => {
    it('reconnects with exponential backoff capped at reconnectMaxDelayMs and resets backoff after reconnect succeeds', async () => {
      vi.useFakeTimers()

      const client = createClient({
        reconnectBaseDelayMs: 100,
        reconnectMaxDelayMs: 350,
      })

      client.connect()

      await completeHandshake(latestSocket())
      expect(FakeWebSocket.instances).toHaveLength(1)

      // Attempt 0 -> 100ms
      latestSocket().emitClose()
      await vi.advanceTimersByTimeAsync(99)
      expect(FakeWebSocket.instances).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(FakeWebSocket.instances).toHaveLength(2)

      // Attempt 1 -> 200ms
      latestSocket().emitClose()
      await vi.advanceTimersByTimeAsync(199)
      expect(FakeWebSocket.instances).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(1)
      expect(FakeWebSocket.instances).toHaveLength(3)

      // Attempt 2 -> min(400, 350) = 350ms
      latestSocket().emitClose()
      await vi.advanceTimersByTimeAsync(349)
      expect(FakeWebSocket.instances).toHaveLength(3)
      await vi.advanceTimersByTimeAsync(1)
      expect(FakeWebSocket.instances).toHaveLength(4)

      // Attempt 3 -> still capped at 350ms
      latestSocket().emitClose()
      await vi.advanceTimersByTimeAsync(349)
      expect(FakeWebSocket.instances).toHaveLength(4)
      await vi.advanceTimersByTimeAsync(1)
      expect(FakeWebSocket.instances).toHaveLength(5)

      // Succeeding resets backoff back to 100ms
      await completeHandshake(latestSocket())
      latestSocket().emitClose()
      await vi.advanceTimersByTimeAsync(99)
      expect(FakeWebSocket.instances).toHaveLength(5)
      await vi.advanceTimersByTimeAsync(1)
      expect(FakeWebSocket.instances).toHaveLength(6)
    })

    it('does not reconnect before first successful connection or when autoReconnect is false', async () => {
      vi.useFakeTimers()

      const client = createClient({ reconnectBaseDelayMs: 50, reconnectMaxDelayMs: 50 })

      client.connect()
      latestSocket().emitClose()

      await vi.advanceTimersByTimeAsync(500)
      expect(FakeWebSocket.instances).toHaveLength(1)
      expect(client.state).toBe(RelayClientState.DISCONNECTED)

      const noReconnectClient = createClient({
        autoReconnect: false,
        reconnectBaseDelayMs: 50,
        reconnectMaxDelayMs: 50,
      })

      noReconnectClient.connect()
      await completeHandshake(latestSocket())
      expect(FakeWebSocket.instances).toHaveLength(2)

      latestSocket().emitClose()
      await vi.advanceTimersByTimeAsync(500)
      expect(FakeWebSocket.instances).toHaveLength(2)
    })

    it('does not reconnect after fatal states, while still reconnecting after non-fatal errors once connected', async () => {
      vi.useFakeTimers()

      const fatalErrorCodes = [
        [RelayErrorCode.DESKTOP_DENIED, RelayClientState.FAILED_DESKTOP_DENIED],
        [RelayErrorCode.INVALID_CODE, RelayClientState.FAILED_INVALID_CODE],
        [RelayErrorCode.INVALID_TOKEN, RelayClientState.FAILED_INVALID_TOKEN],
        [RelayErrorCode.MALFORMED_MESSAGE, RelayClientState.FAILED_MALFORMED_MESSAGE],
        [RelayErrorCode.MISSING_PUBKEY, RelayClientState.FAILED_MISSING_PUBKEY],
        [RelayErrorCode.SESSION_EXPIRED, RelayClientState.FAILED_SESSION_EXPIRED],
      ] as const

      for (const [errorCode, expectedState] of fatalErrorCodes) {
        expect(isFatalRelayClientState(expectedState)).toBe(true)

        const states: RelayClientState[] = []
        const client = createClient({
          onStateChange: (state) => {
            states.push(state)
          },
          reconnectBaseDelayMs: 50,
          reconnectMaxDelayMs: 50,
        })

        client.connect()

        const socket = latestSocket()

        await completeHandshake(socket)

        const countBefore = FakeWebSocket.instances.length

        socket.emitFrame([RelayOpcode.ERROR, { code: errorCode }])
        socket.emitClose()
        await vi.advanceTimersByTimeAsync(200)

        expect(states).toContain(expectedState)
        expect(client.state).toBe(RelayClientState.DISCONNECTED)
        expect(FakeWebSocket.instances).toHaveLength(countBefore)
      }

      // Non-fatal error after a prior successful connection still schedules reconnect
      const recoverableClient = createClient({ reconnectBaseDelayMs: 50, reconnectMaxDelayMs: 50 })

      recoverableClient.connect()

      const initialSocket = latestSocket()

      await completeHandshake(initialSocket)

      const countBeforeNonFatal = FakeWebSocket.instances.length

      initialSocket.emitFrame([RelayOpcode.ERROR, { code: RelayErrorCode.RELAY_UNREACHABLE }])
      expect(recoverableClient.state).toBe(RelayClientState.FAILED_RELAY_UNREACHABLE)
      initialSocket.emitClose()

      await vi.advanceTimersByTimeAsync(50)
      expect(FakeWebSocket.instances).toHaveLength(countBeforeNonFatal + 1)
    })

    it('cancels scheduled reconnect when a DISCONNECTED state listener calls close()', async () => {
      vi.useFakeTimers()

      const client = createClient({ reconnectBaseDelayMs: 50, reconnectMaxDelayMs: 50 })

      client.onStateChange((state) => {
        if (state === RelayClientState.DISCONNECTED) {
          client.close()
        }
      })

      client.connect()
      await completeHandshake(latestSocket())
      expect(FakeWebSocket.instances).toHaveLength(1)

      latestSocket().emitClose()
      await vi.advanceTimersByTimeAsync(500)

      expect(FakeWebSocket.instances).toHaveLength(1)
      expect(client.state).toBe(RelayClientState.DISCONNECTED)
    })

    it('transitions to FAILED_NO_DESKTOP and closes socket on connect timeout', async () => {
      vi.useFakeTimers()

      const states: RelayClientState[] = []
      const client = createClient({
        connectTimeoutMs: 1000,
        onStateChange: (state) => {
          states.push(state)
        },
      })

      client.connect()

      const socket = latestSocket()

      socket.emitOpen()
      await vi.advanceTimersByTimeAsync(999)
      expect(client.state).toBe(RelayClientState.CONNECTING)
      expect(socket.close).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      expect(states).toEqual([RelayClientState.CONNECTING, RelayClientState.FAILED_NO_DESKTOP])
      expect(socket.close).toHaveBeenCalledTimes(1)
    })

    it('closes the socket when heartbeat send fails', async () => {
      vi.useFakeTimers()

      const client = createClient({ heartbeatIntervalMs: 1000 })

      client.connect()

      const socket = latestSocket()

      await completeHandshake(socket)

      socket.sendImpl = () => {
        throw new Error('socket write failed')
      }

      const closed = socket.waitForClose()

      await vi.advanceTimersByTimeAsync(1000)
      await closed

      expect(socket.close).toHaveBeenCalledTimes(1)
    })

    it('clears connect timer, heartbeat timer, and detaches socket listeners on close and reconnect', async () => {
      vi.useFakeTimers()

      // Closing during CONNECTING clears connect timer and detaches all listeners
      const pendingStates: RelayClientState[] = []
      const pendingClient = createClient({
        connectTimeoutMs: 500,
        onStateChange: (state) => {
          pendingStates.push(state)
        },
      })

      pendingClient.connect()

      const pendingSocket = latestSocket()

      expect(pendingSocket.listenerCount('open')).toBe(1)
      expect(pendingSocket.listenerCount('message')).toBe(1)
      expect(pendingSocket.listenerCount('close')).toBe(1)
      expect(pendingSocket.listenerCount('error')).toBe(1)

      pendingSocket.emitClose()

      expect(pendingSocket.listenerCount('open')).toBe(0)
      expect(pendingSocket.listenerCount('message')).toBe(0)
      expect(pendingSocket.listenerCount('close')).toBe(0)
      expect(pendingSocket.listenerCount('error')).toBe(0)
      expect(vi.getTimerCount()).toBe(0)

      await vi.advanceTimersByTimeAsync(1000)
      expect(pendingStates).toEqual([RelayClientState.CONNECTING, RelayClientState.DISCONNECTED])

      // Closing after CONNECTED clears heartbeat timer (no leaked interval remains)
      const noReconnectClient = createClient({ autoReconnect: false, heartbeatIntervalMs: 1000 })

      noReconnectClient.connect()

      const heartbeatSocket = latestSocket()

      await completeHandshake(heartbeatSocket)
      expect(vi.getTimerCount()).toBe(1)

      heartbeatSocket.emitClose()
      expect(vi.getTimerCount()).toBe(0)

      // Closing after CONNECTED detaches old socket listeners so stale events cannot affect reconnects
      const reconnectClient = createClient({
        heartbeatIntervalMs: 1000,
        reconnectBaseDelayMs: 50,
        reconnectMaxDelayMs: 50,
      })

      reconnectClient.connect()

      const firstSocket = latestSocket()

      await completeHandshake(firstSocket)
      firstSocket.emitClose()

      expect(firstSocket.listenerCount('open')).toBe(0)
      expect(firstSocket.listenerCount('message')).toBe(0)
      expect(firstSocket.listenerCount('close')).toBe(0)
      expect(firstSocket.listenerCount('error')).toBe(0)

      await vi.advanceTimersByTimeAsync(50)

      const secondSocket = latestSocket()

      expect(secondSocket).not.toBe(firstSocket)
      await completeHandshake(secondSocket)

      // Firing stale events on the detached first socket must not disturb the active second socket
      firstSocket.emitClose()
      firstSocket.emitError()
      expect(reconnectClient.state).toBe(RelayClientState.CONNECTED)
      expect(reconnectClient.isConnected).toBe(true)
    })
  })

  describe('handshake async race guards', () => {
    it('aborts #sendIdentity without sending SECRET if closed while crypto.subtle.importKey is pending', async () => {
      const client = createClient()

      client.connect()

      const socket = latestSocket()

      socket.emitOpen()

      const importKey = globalThis.crypto.subtle.importKey.bind(globalThis.crypto.subtle)
      const importKeyGate = createAsyncGate()
      const encryptSpy = vi.spyOn(globalThis.crypto.subtle, 'encrypt')

      vi.spyOn(globalThis.crypto.subtle, 'importKey').mockImplementationOnce((...args) => {
        return importKeyGate.wrap(() => {
          return importKey(...args)
        })
      })

      socket.emitFrame([RelayOpcode.CONNECT_PUBKEY, rsaPublicKeyPem])
      expect(client.state).toBe(RelayClientState.HANDSHAKING)

      await importKeyGate.entered
      client.close()
      importKeyGate.release()
      await importKeyGate.settled
      await flushMicrotasks()

      expect(client.state).toBe(RelayClientState.DISCONNECTED)
      expect(socket.sent).toHaveLength(1)
      expect(encryptSpy).not.toHaveBeenCalled()
    })

    it('does not overwrite #sharedKey or send stale SECRET on a replacement socket when RSA encryption resolves late', async () => {
      vi.useFakeTimers()

      const client = createClient({
        reconnectBaseDelayMs: 50,
        reconnectMaxDelayMs: 50,
      })

      // First establish a successful session so auto-reconnect is armed
      client.connect()

      const initialSocket = latestSocket()

      await completeHandshake(initialSocket)
      initialSocket.emitClose()

      // Reconnect attempt #1 starts handshake, then gets stuck in RSA-OAEP encrypt
      await vi.advanceTimersByTimeAsync(50)

      const staleSocket = latestSocket()

      staleSocket.emitOpen()

      const encrypt = globalThis.crypto.subtle.encrypt.bind(globalThis.crypto.subtle)
      const encryptGate = createAsyncGate()

      vi.spyOn(globalThis.crypto.subtle, 'encrypt').mockImplementationOnce((...args) => {
        return encryptGate.wrap(() => {
          return encrypt(...args)
        })
      })

      staleSocket.emitFrame([RelayOpcode.CONNECT_PUBKEY, rsaPublicKeyPem])
      await encryptGate.entered

      // Stale socket drops before RSA encrypt resolves; reconnect attempt #2 completes with a fresh key
      staleSocket.emitClose()
      await vi.advanceTimersByTimeAsync(50)

      const activeSocket = latestSocket()

      expect(activeSocket).not.toBe(staleSocket)

      const { aesKey: activeAesKey } = await completeHandshake(activeSocket)
      const activeSentCountBeforeRelease = activeSocket.sent.length

      // Now release stale socket's RSA encryption
      encryptGate.release()
      await encryptGate.settled
      await flushMicrotasks()

      // Neither socket should receive a stale SECRET frame, and activeSocket's #sharedKey must remain intact
      expect(staleSocket.sent).toHaveLength(1)
      expect(activeSocket.sent).toHaveLength(activeSentCountBeforeRelease)

      await client.send('verify-active-key')
      await expect(decryptSendFrame(activeAesKey, activeSocket.sent.at(-1) ?? '')).resolves.toBe('verify-active-key')
    })

    it('transitions to FAILED_NO_DESKTOP on corrupt PEM when active, and ignores late rejection after close', async () => {
      const states: RelayClientState[] = []
      const client = createClient({
        onStateChange: (state) => {
          states.push(state)
        },
      })

      client.connect()

      const socket = latestSocket()
      const closed = socket.waitForClose()

      socket.emitOpen()
      socket.emitFrame([RelayOpcode.CONNECT_PUBKEY, '-----BEGIN PUBLIC KEY-----\nnot-valid-base64!!!\n-----END PUBLIC KEY-----'])
      await closed

      expect(states).toEqual([RelayClientState.CONNECTING, RelayClientState.HANDSHAKING, RelayClientState.FAILED_NO_DESKTOP])
      expect(socket.close).toHaveBeenCalledTimes(1)

      // Late rejection after client.close() does not flip DISCONNECTED back to FAILED_NO_DESKTOP
      const closedStates: RelayClientState[] = []
      const closedClient = createClient({
        onStateChange: (state) => {
          closedStates.push(state)
        },
      })

      closedClient.connect()

      const secondSocket = latestSocket()

      secondSocket.emitOpen()

      const encryptGate = createAsyncGate()

      vi.spyOn(globalThis.crypto.subtle, 'encrypt').mockImplementationOnce(() => {
        return encryptGate.wrap(() => {
          return Promise.reject(new Error('Expected encryptGate to reject before running'))
        })
      })

      secondSocket.emitFrame([RelayOpcode.CONNECT_PUBKEY, rsaPublicKeyPem])
      await encryptGate.entered

      closedClient.close()
      encryptGate.reject(new Error('late crypto failure'))
      await encryptGate.settled
      await flushMicrotasks()

      expect(closedClient.state).toBe(RelayClientState.DISCONNECTED)
      expect(closedStates).not.toContain(RelayClientState.FAILED_NO_DESKTOP)
    })
  })
})
