import { afterEach, expect, it, vi } from 'vitest'

import { useRelayStore } from './relay-store'
import { useSessionStore } from './session-store'

afterEach(() => {
  useRelayStore.getState().disconnect()
})

it('persists an explicit pairing again after another tab saved a different desktop', () => {
  const { connect } = useRelayStore.getState()
  const { deviceId } = useSessionStore.getState()

  connect('123456')
  localStorage.setItem('shoma:connection', JSON.stringify({ state: { connectionCode: '654321', deviceId }, version: 1 }))

  const changed = vi.fn()
  const unsubscribe = useSessionStore.subscribe(changed)

  connect('123456')
  unsubscribe()

  expect(JSON.parse(localStorage.getItem('shoma:connection') ?? 'null')).toEqual({
    state: { connectionCode: '123456', deviceId },
    version: 1,
  })

  expect(changed).not.toHaveBeenCalled()
})
