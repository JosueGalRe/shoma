import { onCleanup } from 'solid-js'

import { useRelayStore } from '@/core/state/relay-store'
import { isRecord } from '@/lib/type-guards'

import { isReadyCheckAction, NOTIFICATION_ACTION } from './notification-actions'

import type { UseReadyCheckResult } from '@/features/ready-check/ready-check-types'

export function useNotificationActions(readyCheck: Pick<UseReadyCheckResult, 'accept' | 'decline'>): void {
  const worker = navigator.serviceWorker

  if (!worker) {
    return
  }

  function respond({ data }: MessageEvent<unknown>): void {
    if (!isRecord(data) || data.type !== NOTIFICATION_ACTION || !isReadyCheckAction(data.action)) {
      return
    }

    if (useRelayStore.getState().status !== 'connected') {
      return
    }

    // The overlay's handlers check the live phase, answer and countdown again before sending.
    if (data.action === 'ready-check-accept') {
      void readyCheck.accept()
    } else {
      void readyCheck.decline()
    }
  }

  worker.addEventListener('message', respond)

  onCleanup(() => {
    worker.removeEventListener('message', respond)
  })
}
