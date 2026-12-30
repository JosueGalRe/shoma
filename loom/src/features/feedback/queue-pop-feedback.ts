import { type Accessor, createEffect, onCleanup } from 'solid-js'

import { createQueuePopFeedbackTracker } from './queue-pop-feedback-utils'

import type { GameflowPhase } from '@/core/state/gameflow-store'

export { createQueuePopFeedbackTracker, playQueuePopSound, triggerQueuePopVibration } from './queue-pop-feedback-utils'

export function useQueuePopFeedback(phase: Accessor<GameflowPhase | null>): void {
  const tracker = createQueuePopFeedbackTracker()

  createEffect(phase, (currentPhase) => {
    tracker.handlePhase(currentPhase)
  })

  onCleanup(() => {
    tracker.reset()
  })
}
