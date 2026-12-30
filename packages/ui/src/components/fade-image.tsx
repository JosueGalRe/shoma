import { Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface FadeImageProps {
  // Empty by default: most art only decorates what its label already names
  alt?: string
  fallback?: JSX.Element
  // `lazy` for the art of long lists, loaded as it's scrolled to
  loading?: 'lazy'
  onError?: (failedSrc: string) => void
  src: string
  style?: StyleXStyles
}

// Art that fades in once loaded instead of popping in. One already in the cache shows at once.
// The ref finds it complete and marks it before the first paint
export function FadeImage(props: FadeImageProps) {
  const [result, setResult] = createSignal<{ loaded: boolean; src: string } | undefined>(undefined)

  const loaded = () => {
    const current = result()

    return current?.src === props.src && current.loaded
  }

  const failedWithFallback = () => {
    const current = result()

    return current?.src === props.src && !current.loaded && props.fallback !== undefined
  }

  function handleError(event: Event) {
    const failedSrc =
      event.currentTarget instanceof HTMLImageElement ? (event.currentTarget.getAttribute('src') ?? props.src) : props.src

    if (props.fallback !== undefined) {
      setResult({ loaded: false, src: failedSrc })
    }

    props.onError?.(failedSrc)
  }

  function handleLoad() {
    setResult({ loaded: true, src: props.src })
  }

  return (
    <Show fallback={props.fallback} when={!failedWithFallback()}>
      <img
        ref={(node) => {
          if (node.complete && node.naturalWidth > 0 && !loaded()) {
            setResult({ loaded: true, src: props.src })
          }
        }}
        alt={props.alt ?? ''}
        draggable={false}
        loading={props.loading}
        src={props.src}
        onError={handleError}
        onLoad={handleLoad}
        {...attrs(styles.image, !loaded() && styles.loading, props.style)}
      />
    </Show>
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
