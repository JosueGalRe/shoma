import { expect, test, vi } from 'vitest'

import { QrDecoderLoadError, scanQr } from './scan-qr'

vi.mock('./read-qr-frame', () => {
  throw new TypeError('Failed to fetch dynamically imported module')
})

test('a stale decoder chunk releases the camera and reports a load error', async () => {
  const stop = vi.fn()
  const video = document.createElement('video')
  const onScanning = vi.fn()

  vi.spyOn(video, 'play').mockResolvedValue()

  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: async () => {
        return {
          getTracks: () => {
            return [{ stop }]
          },
        }
      },
    },
  })

  try {
    await expect(
      scanQr({
        onScanning,
        readText: () => {
          return null
        },
        signal: new AbortController().signal,
        video,
      }),
    ).rejects.toBeInstanceOf(QrDecoderLoadError)

    expect(stop).toHaveBeenCalledOnce()
    expect(onScanning).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
})
