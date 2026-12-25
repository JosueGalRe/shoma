export interface ScanQrOptions {
  onScanning: () => void
  // What the scan ends with, or null to go on with the next frame
  readText: (text: string) => string | null
  signal: AbortSignal
  video: HTMLVideoElement
}
