import {
  closeNotification,
  playMatchFoundAudio,
  showNotification,
  translateNotification,
} from '@/features/notifications/notification-utils'

import type { QueuePopFeedbackTracker } from './queue-pop-feedback-types'

// A little over the client's 12
const READY_CHECK_SECONDS = 15
const QUEUE_POP_VIBRATION_PATTERN: number[] = [500, 250, 500, 250, 500, 250, 500, 250]

export function playQueuePopSound(): void {
  playMatchFoundAudio()
}

export function triggerQueuePopVibration(): void {
  if (typeof navigator === 'undefined') {
    return
  }

  if (typeof navigator.vibrate !== 'function') {
    return
  }

  try {
    navigator.vibrate(QUEUE_POP_VIBRATION_PATTERN)
  } catch {
    // Ignore unsupported or blocked vibration calls.
  }
}

export function createQueuePopFeedbackTracker(): QueuePopFeedbackTracker {
  let previousPhase: string | null = null

  return {
    handlePhase(phase: string | null): void {
      // The one place a pop alerts, whatever screen is open: a second play() restarts the sound, and each system
      // Notification rings on its own on Android
      if (previousPhase === 'Matchmaking' && phase === 'ReadyCheck') {
        const { body, title } = translateNotification('match-found')

        showNotification(title, { body, tag: 'match-found' }, READY_CHECK_SECONDS)
        playQueuePopSound()
        triggerQueuePopVibration()
      }

      if (previousPhase === 'ReadyCheck' && phase !== 'ReadyCheck') {
        closeNotification('match-found')
      }

      previousPhase = phase
    },
    reset(): void {
      if (previousPhase === 'ReadyCheck') {
        closeNotification('match-found')
      }

      previousPhase = null
    },
  }
}
