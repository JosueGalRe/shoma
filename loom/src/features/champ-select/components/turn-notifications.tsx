import { createEffect, createMemo, onCleanup } from 'solid-js'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { champSelectSessionDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useRelayStore } from '@/core/state/relay-store'
import { normalizeTimer, readClockKey, readCurrentAction } from '@/features/champ-select/champ-select-actions'
import { readQueryData } from '@/features/champ-select/query-utils'
import { closeNotification, notify } from '@/features/notifications/notification-manager'
import { useCountdown } from '@/hooks/use-countdown'

const LOW_TIMER_SECONDS = 10

function closeTurnNotifications(): void {
  closeNotification('your-turn-ban')
  closeNotification('your-turn-pick')
  closeNotification('low-timer')
}

// Tells the player's turn and its last seconds, once per action, whatever screen is open. It draws nothing: a component
// Only so its countdown doesn't render the layout every second
export function TurnNotifications() {
  const transport = useSharedLCUTransport()
  const relay = useRelayStore()
  const sessionQuery = useQuery(() => {
    return createLcuQueryOptions(champSelectSessionDescriptor, transport())
  })

  useLcuObserverSync(() => {
    return { ...champSelectSessionDescriptor, isUpdatesOnly: sessionQuery.isSuccess }
  }, transport)

  const session = createMemo(() => {
    return readQueryData(sessionQuery)
  })
  const isLost = createMemo(() => {
    return relay.status === 'lost'
  })
  const countdown = useCountdown(
    () => {
      return normalizeTimer(session())
    },
    undefined,
    () => {
      return readClockKey(session())
    },
  )
  const action = createMemo(() => {
    const currentSession = session()

    return readCurrentAction(
      currentSession?.actions ?? [],
      currentSession?.localPlayerCellId ?? null,
      currentSession?.timer?.phase,
    )
  })
  // While the bans are revealed the first pick is already the pending action, but not in progress yet
  const turn = createMemo(() => {
    const currentAction = action()

    return currentAction && currentAction.isInProgress !== false ? currentAction : null
  })
  // The ids start over with each game
  const turnKey = createMemo(() => {
    const currentTurn = turn()

    return currentTurn ? `${session()?.gameId || ''}:${currentTurn.id}` : null
  })
  const told = new Set<string>()
  let updatedAtLoss: number | null = null

  // Back from a lost connection, what the client said before it doesn't count
  createEffect(
    () => {
      return { lost: isLost(), updatedAt: sessionQuery.dataUpdatedAt }
    },
    ({ lost, updatedAt }) => {
      if (lost) {
        updatedAtLoss = updatedAt
      }
    },
  )

  // Without the id of its game, a turn is only known until the client says there is no champ select
  createEffect(
    () => {
      return session() === null
    },
    (hasEnded) => {
      if (!hasEnded) {
        return
      }

      for (const key of told) {
        if (key.startsWith(':')) {
          told.delete(key)
        }
      }
    },
  )

  let activeTurnKey: string | null = null

  onCleanup(() => {
    if (activeTurnKey !== null) {
      closeTurnNotifications()
      activeTurnKey = null
    }
  })

  createEffect(
    () => {
      return {
        isBan: turn()?.type === 'ban',
        key: turnKey(),
        lost: isLost(),
        remaining: countdown.remaining,
        updatedAt: sessionQuery.dataUpdatedAt,
      }
    },
    ({ isBan, key, lost, remaining, updatedAt }) => {
      // Once the turn is over (or changes), close its notifications before showing the next turn's
      if (activeTurnKey !== null && activeTurnKey !== key) {
        closeTurnNotifications()
      }

      activeTurnKey = key

      if (key === null || lost || updatedAt === updatedAtLoss) {
        return
      }

      if (!told.has(key)) {
        told.add(key)
        notify(isBan ? 'your-turn-ban' : 'your-turn-pick', {}, remaining)
      }

      const lowTimerKey = `${key}:low`

      if (remaining > 0 && remaining < LOW_TIMER_SECONDS && !told.has(lowTimerKey)) {
        told.add(lowTimerKey)
        notify('low-timer', { seconds: String(remaining) }, remaining)
      }
    },
  )

  return null
}
