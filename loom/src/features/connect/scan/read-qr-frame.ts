import { decodeQR } from 'qr/decode.js'

const MAX_SIDE = 600

const canvas = document.createElement('canvas')
const context = canvas.getContext('2d', { willReadFrequently: true })

// The text of the QR in the middle square of the frame, which is what the viewfinder shows; null when there's none
export function readQrFrame(video: HTMLVideoElement): string | null {
  if (!context) {
    throw new Error('The browser has no 2D canvas.')
  }

  const { videoHeight, videoWidth } = video
  const side = Math.min(videoHeight, videoWidth)

  if (side === 0) {
    return null
  }

  const target = Math.min(side, MAX_SIDE)

  canvas.height = target
  canvas.width = target
  context.drawImage(video, (videoWidth - side) / 2, (videoHeight - side) / 2, side, side, 0, 0, target, target)

  const image = context.getImageData(0, 0, target, target)

  try {
    return decodeQR(image)
  } catch {
    // How the library says that the frame has no readable QR
    return null
  }
}
