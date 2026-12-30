import type { Accessor } from 'solid-js'

export type QrScannerStatus = 'denied' | 'failed' | 'paused' | 'scanning' | 'starting' | 'unavailable'

export interface UseQrScannerOptions {
  // Only when a tap opened the scanner: a reload or the browser's Forward waits for one
  autoStart: Accessor<boolean> | boolean
  onCode: (code: string) => void
}
