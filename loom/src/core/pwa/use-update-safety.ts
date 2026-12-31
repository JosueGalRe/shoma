import { createSignal, onCleanup } from 'solid-js'

import { hashKey, useQueryClient } from '@tanstack/solid-query'

import { gameflowPhaseDescriptor, queueDescriptor, queueSearchDescriptor, readyCheckDescriptor } from '@/core/lcu/queries'
import { useNavigationStore } from '@/core/navigation'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useRelayStore } from '@/core/state/relay-store'

// Active match phases are passive in Loom ("match in progress") and reloading never interrupts the League client.
const IDLE_PHASES = new Set([
  'None',
  'Lobby',
  'GameStart',
  'InProgress',
  'Reconnect',
  'WaitingForStats',
  'PreEndOfGame',
  'EndOfGame',
])
const SESSION_QUERIES = new Set(
  [gameflowPhaseDescriptor, queueDescriptor, queueSearchDescriptor, readyCheckDescriptor].map(({ queryKey }) => {
    return hashKey(queryKey)
  }),
)

export function useUpdateSafety() {
  const query = useQueryClient()
  const relay = useRelayStore()
  const navigation = useNavigationStore()
  const transport = useSharedLCUTransport()

  // Follow the connected screens' cache without initiating any LCU reads on the pairing screen.
  function idle() {
    const phase = query.getQueryState<string | null>(gameflowPhaseDescriptor.queryKey)
    const queue = query.getQueryData<ReturnType<typeof queueDescriptor.parse>>(queueDescriptor.queryKey)
    const search = query.getQueryData<ReturnType<typeof queueSearchDescriptor.parse>>(queueSearchDescriptor.queryKey)
    const ready = query.getQueryData<ReturnType<typeof readyCheckDescriptor.parse>>(readyCheckDescriptor.queryKey)

    return (
      phase?.status === 'success' &&
      phase.fetchStatus === 'idle' &&
      IDLE_PHASES.has(phase.data ?? '') &&
      queue?.isSearching === false &&
      !search?.isCurrentlyInQueue &&
      ready?.state !== 'InProgress'
    )
  }

  const [idleSession, setIdleSession] = createSignal(idle(), { ownedWrite: true })
  const [writing, setWriting] = createSignal(query.isMutating() > 0, { ownedWrite: true })

  onCleanup(
    query.getQueryCache().subscribe((event) => {
      if ((event.type === 'updated' || event.type === 'removed') && SESSION_QUERIES.has(event.query.queryHash)) {
        setIdleSession(idle())
      }
    }),
  )

  onCleanup(
    query.getMutationCache().subscribe(() => {
      setWriting(query.isMutating() > 0)
    }),
  )

  return () => {
    if (writing() || transport()?.hasPendingWrites || relay.status === 'connecting' || relay.status === 'lost') {
      return false
    }

    if (relay.status !== 'connected') {
      return navigation.screen.screen === 'connect'
    }

    return navigation.screen.screen === 'lobby' && idleSession()
  }
}
