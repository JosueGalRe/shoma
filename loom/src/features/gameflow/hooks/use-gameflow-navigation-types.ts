import type { ConnectedGameflowRoute } from '@/core/navigation'
import type { GameflowPhase } from '@/core/state/gameflow-store'

export type { ConnectedGameflowRoute }

export interface GameflowNavigationState {
  phase: GameflowPhase | null
  isTransitioning: boolean
  transitionTarget: ConnectedGameflowRoute | null
}
