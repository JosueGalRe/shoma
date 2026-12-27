import { type ReactNode, useState } from 'react'

import { create, props } from '@stylexjs/stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface FadeImageProps {
  // Empty by default: most art only decorates what its label already names
  alt?: string
  fallback?: ReactNode
  // `lazy` for the art of long lists, loaded as it's scrolled to
  loading?: 'lazy'
  onError?: () => void
  src: string
  style?: StyleXStyles
}

// Art that fades in once loaded instead of popping in. One already in the cache shows at once.
// The ref finds it complete and marks it before the first paint
export function FadeImage({ alt = '', fallback, loading, onError, src, style }: FadeImageProps) {
  const [result, setResult] = useState<{ loaded: boolean; src: string }>()
  const loaded = result?.src === src && result.loaded
  const handlesError = fallback !== undefined || onError !== undefined

  if (handlesError && result && result.src !== src) {
    setResult(undefined)
  }

  if (result?.src === src && !result.loaded && fallback !== undefined) {
    return fallback
  }

  function showFallback() {
    setResult({ loaded: false, src })
    onError?.()
  }

  return (
    <img
      key={handlesError ? src : undefined}
      ref={(node) => {
        if (node?.complete && node.naturalWidth > 0 && !loaded) {
          setResult({ loaded: true, src })
        }
      }}
      alt={alt}
      draggable={false}
      loading={loading}
      src={src}
      onError={fallback === undefined ? onError : showFallback}
      onLoad={() => {
        setResult({ loaded: true, src })
      }}
      {...props(styles.image, !loaded && styles.loading, style)}
    />
  )
}

const styles = create({
  image: {
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
  },
  loading: {
    opacity: 0,
  },
})
