import { Show } from '@solidjs/web'

import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { TopBar } from '@/components/layout/top-bar'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, gameflowSessionDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useLobbyQueueArt } from '@/features/lobby/hooks/use-lobby-queue-art'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'

import type { MatchStatusScreenProps } from './lobby-screen-types'

// Figma "Match in progress/finalized" (451:39005): one line over the game's map art while it runs and once it ends
export function MatchStatusScreen(props: MatchStatusScreenProps) {
  const transport = useSharedLCUTransport()
  // The game's queue: the client deletes the lobby when the game starts
  const sessionQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowSessionDescriptor, transport())
  })
  const queueArt = useLobbyQueueArt(() => {
    return readQueryData(sessionQuery)?.queue?.id ?? null
  })

  useLcuObserverSync(gameflowSessionDescriptor, transport)

  return (
    <div {...attrs(styles.screen)}>
      <ScreenBackground image={queueArt.backgroundUrl} />

      <TopBar backDisabled={props.backDisabled ?? false} onBack={props.onBack} />

      {/* Under the arrow it is about, over the screen: its line moves nothing */}
      <Show when={props.error}>
        {(error) => {
          return (
            <p role="alert" {...attrs(text.body4, styles.error)}>
              {error()}
            </p>
          )
        }}
      </Show>

      <main {...attrs(styles.content)}>
        <h1 {...attrs(text.heading2, styles.message)}>{props.message}</h1>
      </main>
    </div>
  )
}

const styles = create({
  content: {
    alignItems: 'center',
    display: 'flex',
    flexGrow: 1,
    justifyContent: 'center',
    // The Figma centers the line on the screen, not under the top bar
    paddingBlockEnd: 88,
    paddingInline: 24,
  },
  error: {
    color: color.danger,
    insetInline: 24,
    margin: 0,
    position: 'absolute',
    // The bar's 40px arrow and its 16 around
    top: 72,
  },
  message: {
    color: color.text,
    margin: 0,
    textAlign: 'center',
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
    position: 'relative',
  },
})
