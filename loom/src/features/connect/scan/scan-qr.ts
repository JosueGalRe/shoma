import type { ScanQrOptions } from './scan-qr-types'

const FRAME_INTERVAL_MS = 120

export class QrDecoderLoadError extends Error {
  override readonly name = 'QrDecoderLoadError'
}

function waitForNextFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, FRAME_INTERVAL_MS)
  })
}

// Turns the camera on and reads its frames, on this device, until `readText` takes one. The camera is off by the time it
// Ends, fails or aborts, and also when the permission comes after the abort
export async function scanQr({ onScanning, readText, signal, video }: ScanQrOptions): Promise<string> {
  // Without `mediaDevices` (a page over HTTP) this throws, as any other camera failure
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, height: { ideal: 720 }, width: { ideal: 1280 } },
  })
  const tracks = stream.getTracks()

  const release = () => {
    for (const track of tracks) {
      track.stop()
    }

    // A newer scan may have the video already
    if (video.srcObject === stream) {
      video.srcObject = null
    }
  }

  signal.addEventListener('abort', release, { once: true })

  try {
    signal.throwIfAborted()
    video.srcObject = stream

    const [decoder] = await Promise.all([
      import('./read-qr-frame').catch(() => {
        return null
      }),
      video.play(),
    ])

    signal.throwIfAborted()

    if (!decoder) {
      throw new QrDecoderLoadError()
    }

    onScanning()

    for (;;) {
      const text = decoder.readQrFrame(video)
      const result = text === null ? null : readText(text)

      if (result !== null) {
        return result
      }

      // eslint-disable-next-line no-await-in-loop -- One frame after another
      await waitForNextFrame()
      signal.throwIfAborted()

      // Another app took the camera, or its permission is gone
      if (
        tracks.every((track) => {
          return track.readyState === 'ended'
        })
      ) {
        throw new Error('The camera stopped.')
      }
    }
  } finally {
    signal.removeEventListener('abort', release)
    release()
  }
}
