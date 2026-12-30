import { createEffect, createSignal, onSettled } from 'solid-js'

import { readPairingLink } from '../connect-utils'

import { QrDecoderLoadError, scanQr } from './scan-qr'

import type { QrScannerStatus, UseQrScannerOptions } from './use-qr-scanner-types'

export function useQrScanner(options: UseQrScannerOptions) {
  let videoElement: HTMLVideoElement | null = null
  let scan: AbortController | null = null

  const readAutoStart = () => {
    return typeof options.autoStart === 'function' ? options.autoStart() : options.autoStart
  }

  const [status, setStatus] = createSignal<QrScannerStatus>(() => {
    return readAutoStart() ? 'starting' : 'paused'
  })
  const [hasUnknownCode, setHasUnknownCode] = createSignal(false)

  const videoRef = (element: HTMLVideoElement) => {
    videoElement = element
  }

  const stop = () => {
    if (scan) {
      scan.abort()
      scan = null
      setStatus('paused')
    }
  }

  const run = async () => {
    const video = videoElement

    if (!video) {
      return
    }

    const controller = new AbortController()

    scan?.abort()
    scan = controller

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

      scan = null
      options.onCode(code)
    } catch (error) {
      if (controller.signal.aborted) {
        return
      }

      scan = null

      if (error instanceof QrDecoderLoadError) {
        setStatus('unavailable')

        return
      }

      setStatus(error instanceof DOMException && error.name === 'NotAllowedError' ? 'denied' : 'failed')
    }
  }

  const start = () => {
    setHasUnknownCode(false)
    setStatus('starting')
    void run()
  }

  // External system sync: the camera. It goes off with the screen, with the app in the background and as soon as the
  // Browser goes back, before the screen leaves; only a tap turns it on again
  onSettled(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stop()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    globalThis.addEventListener('popstate', stop)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      globalThis.removeEventListener('popstate', stop)
      scan?.abort()
      scan = null
    }
  })

  createEffect(readAutoStart, (shouldAutoStart) => {
    if (!shouldAutoStart) {
      return undefined
    }

    void run()

    return () => {
      scan?.abort()
      scan = null
    }
  })

  return { hasUnknownCode, start, status, stop, videoRef }
}
