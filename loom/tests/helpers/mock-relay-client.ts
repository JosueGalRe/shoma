type Listener = () => void
type DataListener = (payload: string) => void

export class MockRelayClient {
  readonly sentPayloads: string[] = []
  readonly #dataListeners = new Set<DataListener>()
  readonly #openListeners = new Set<Listener>()
  readonly #closeListeners = new Set<Listener>()

  connected = true

  get isConnected(): boolean {
    return this.connected
  }

  onData(listener: DataListener): () => void {
    this.#dataListeners.add(listener)

    return () => {return this.#dataListeners.delete(listener)}
  }

  onOpen(listener: Listener): () => void {
    this.#openListeners.add(listener)

    return () => {return this.#openListeners.delete(listener)}
  }

  onClose(listener: Listener): () => void {
    this.#closeListeners.add(listener)

    return () => {return this.#closeListeners.delete(listener)}
  }

  send(payload: string): Promise<void> {
    this.sentPayloads.push(payload)

    return Promise.resolve()
  }

  emitData(frame: unknown[]): void {
    const payload = JSON.stringify(frame)

    this.#dataListeners.forEach((listener) => {return listener(payload)})
  }

  emitOpen(): void {
    this.connected = true
    this.#openListeners.forEach((listener) => {return listener()})
  }

  emitClose(): void {
    this.connected = false
    this.#closeListeners.forEach((listener) => {return listener()})
  }
}
