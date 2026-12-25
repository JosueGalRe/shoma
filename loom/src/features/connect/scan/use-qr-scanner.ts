import { useCallback, useEffect, useRef, useState } from 'react'

import { readPairingLink } from '../connect-utils'

import { scanQr } from './scan-qr'

import type { QrScannerStatus, UseQrScannerOptions } from './use-qr-scanner-types'

export function useQrScanner({ autoStart, onCode }: UseQrScannerOptions) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const scan = useRef<AbortController | null>(null)
  const onCodeRef = useRef(onCode)
  const [status, setStatus] = useState<QrScannerStatus>(autoStart ? 'starting' : 'paused')
  const [hasUnknownCode, setHasUnknownCode] = useState(false)

  useEffect(() => {
    onCodeRef.current = onCode
  })

  const stop = useCallback(() => {
    if (scan.current) {
      scan.current.abort()
      scan.current = null
      setStatus('paused')
    }
  }, [])

  const run = useCallback(async () => {
    const video = videoRef.current

    if (!video) {
      return
    }

    const controller = new AbortController()

    scan.current?.abort()
    scan.current = controller

    try {
      const code = await scanQr({
        onScanning: () => {
          setStatus('scanning')
        },
        readText: (text) => {
          const pairingCode = readPairingLink(text, globalThis.location.origin)

          setHasUnknownCode(pairingCode === null)

          return pairingCode
        },
        signal: controller.signal,
        video,
      })

      // Left while it ended
      if (controller.signal.aborted) {
        return
      }

      scan.current = null
      onCodeRef.current(code)
    } catch (error) {
      if (controller.signal.aborted) {
        return
      }

      scan.current = null
      setStatus(error instanceof DOMException && error.name === 'NotAllowedError' ? 'denied' : 'failed')
    }
  }, [])

  const start = () => {
    setHasUnknownCode(false)
    setStatus('starting')
    void run()
  }

  // External system sync: the camera. It goes off with the screen, with the app in the background and as soon as the
  // Browser goes back, before the screen leaves; only a tap turns it on again
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stop()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    globalThis.addEventListener('popstate', stop)

    if (autoStart) {
      // eslint-disable-next-line react/set-state-in-effect -- `run` only sets state after the camera answers
      void run()
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      globalThis.removeEventListener('popstate', stop)
      scan.current?.abort()
      scan.current = null
    }
  }, [autoStart, run, stop])

  return { hasUnknownCode, start, status, stop, videoRef }
}
