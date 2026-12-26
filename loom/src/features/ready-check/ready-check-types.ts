export type ReadyCheckStatus = 'pending' | 'accepted' | 'declined' | 'expired'

export interface ReadyCheckStoreState {
  status: ReadyCheckStatus
  timer: number
}

export interface ReadyCheckStoreActions {
  accept: () => void
  decline: () => void
  expire: () => void
  reset: () => void
  setTimer: (timer: number) => void
}

export type ReadyCheckStore = ReadyCheckStoreState & ReadyCheckStoreActions

export interface UseReadyCheckResult {
  accept: () => Promise<boolean>
  // Changes as the countdown starts over, though it may be at the same second
  clock: number
  decline: () => Promise<boolean>
  // How many times the connection was lost
  drops: number
  // Since the match popped, as the LCU reports it
  elapsedSeconds: number
  isResponding: boolean
  // It's from before the connection dropped: no answer leaves until the client says it again
  isUpdating: boolean
  status: ReadyCheckStatus
  timer: number
}
