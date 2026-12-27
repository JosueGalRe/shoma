export interface QueueStoreState {
  dodgePenalty: number
  isInQueue: boolean
  queueType: string
  timer: number
}

export interface QueueStoreActions {
  cancelQueue: () => void
  setDodgePenalty: (dodgePenalty: number) => void
  setTimer: (timer: number) => void
  startQueue: (queueType?: string) => void
}

export type QueueStore = QueueStoreState & QueueStoreActions

export interface UseQueueResult {
  dodgePenalty: number
  // The client's estimate in seconds, null while it has none
  estimatedTime: number | null
  gameflowPhase: string | null
  isGameflowLoading: boolean
  isInQueue: boolean
  isLoading: boolean
  isLowPriorityQueue: boolean
  queueType: string
  retryGameflowPhase: () => void
  timer: number
}
