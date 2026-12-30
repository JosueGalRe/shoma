import { createSignal } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'

import type { ModeIconVideoProps } from './create-lobby-steps-types'

// The client's pick animation: the intro once, then the active loop. Mounted only while picked, so a new pick restarts it
export function ModeIconVideo(props: ModeIconVideoProps) {
  const [isLooping, setIsLooping] = createSignal(() => {
    return props.introVideo === undefined
  })

  return (
    <video
      aria-hidden="true"
      autoplay
      loop={isLooping()}
      muted
      playsinline
      src={isLooping() ? props.activeVideo : props.introVideo}
      tabindex={-1}
      onEnded={() => {
        setIsLooping(true)
      }}
      {...attrs(styles.video)}
    />
  )
}

const styles = create({
  video: {
    // Reduced motion keeps the still active icon underneath
    display: { '@media (prefers-reduced-motion: reduce)': 'none', default: 'block' },
    height: '100%',
    inset: 0,
    objectFit: 'contain',
    position: 'absolute',
    width: '100%',
  },
})
