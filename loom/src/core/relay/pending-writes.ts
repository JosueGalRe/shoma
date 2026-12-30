import { createSignal } from 'solid-js'

// Some writes (for example, accepting an invitation) go straight to the transport outside a mutation.
export function createPendingWrites() {
  const [count, setCount] = createSignal(0, { ownedWrite: true })

  async function track<T>(request: Promise<T>): Promise<T> {
    setCount((current) => {
      return current + 1
    })

    try {
      return await request
    } finally {
      setCount((current) => {
        return current - 1
      })
    }
  }

  return { count, track }
}
