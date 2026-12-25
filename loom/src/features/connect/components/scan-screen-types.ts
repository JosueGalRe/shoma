export interface ScanScreenProps {
  autoStart: boolean
  onClose: () => void
  onCode: (code: string) => void
}
