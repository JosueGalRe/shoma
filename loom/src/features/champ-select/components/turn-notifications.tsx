import { useEffect, useRef } from 'react'

import { useQuery } from '@tanstack/react-query'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { champSelectSessionDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { relayStoreSelectors, useRelayStore } from '@/core/state/relay-store'
import { normalizeTimer, readClockKey, readCurrentAction } from '@/features/champ-select/champ-select-actions'
import { closeNotification, notify } from '@/features/notifications/notification-manager'
import { useCountdown } from '@/hooks/use-countdown'

const LOW_TIMER_SECONDS = 10

// Tells the player's turn and its last seconds, once per action, whatever screen is open. It draws nothing: a component
// Only so its countdown doesn't render the layout every second
export function TurnNotifications() {
  const transport = useSharedLCUTransport()
  const { data: session, dataUpdatedAt, isSuccess } = useQuery(createLcuQueryOptions(champSelectSessionDescriptor, transport))
  const isLost = useRelayStore(relayStoreSelectors.status) === 'lost'

  useLcuObserverSync({ ...champSelectSessionDescriptor, isUpdatesOnly: isSuccess }, transport)

  const { remaining } = useCountdown(normalizeTimer(session), undefined, readClockKey(session))
  const action = readCurrentAction(session?.actions ?? [], session?.localPlayerCellId ?? null, session?.timer?.phase)
  // While the bans are revealed the first pick is already the pending action, but not in progress yet
  const turn = action && action.isInProgress !== false ? action : null
  // The ids start over with each game
  const turnKey = turn ? `${session?.gameId || ''}:${turn.id}` : null
  const isBan = turn?.type === 'ban'
  const hasEnded = session === null
  const told = useRef(new Set<string>())
  const updatedAtLoss = useRef<number | null>(null)

  // Back from a lost connection, what the client said before it doesn't count
  useEffect(() => {
    if (isLost) {
      updatedAtLoss.current = dataUpdatedAt
    }
  }, [dataUpdatedAt, isLost])

  // Without the id of its game, a turn is only known until the client says there is no champ select
  useEffect(() => {
    if (hasEnded) {
      told.current.forEach((key) => {
        if (key.startsWith(':')) {
          told.current.delete(key)
        }
      })
    }
  }, [hasEnded])

  useEffect(() => {
    if (turnKey === null || isLost || dataUpdatedAt === updatedAtLoss.current) {
      return
    }

    if (!told.current.has(turnKey)) {
      told.current.add(turnKey)
      notify(isBan ? 'your-turn-ban' : 'your-turn-pick', {}, remaining)
    }

    const lowTimerKey = `${turnKey}:low`

    if (remaining > 0 && remaining < LOW_TIMER_SECONDS && !told.current.has(lowTimerKey)) {
      told.current.add(lowTimerKey)
      notify('low-timer', { seconds: String(remaining) }, remaining)
    }
  }, [dataUpdatedAt, isBan, isLost, remaining, turnKey])

  // Once the turn is over, its notifications no longer apply
  useEffect(() => {
    if (turnKey === null) {
      return undefined
    }

    return () => {
      closeNotification('your-turn-ban')
      closeNotification('your-turn-pick')
      closeNotification('low-timer')
    }
  }, [turnKey])

  return null
}
