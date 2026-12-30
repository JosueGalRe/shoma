import { For } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

export interface LobbyFooterMessage {
  id: string
  role?: 'alert' | 'status'
  text: string
}

interface LobbyFooterMessagesProps {
  messages: LobbyFooterMessage[]
}

// The messages above the lobby's main button, opening and closing their space smoothly so the party above doesn't jump.
// While closing, they keep showing what they said
export function LobbyFooterMessages(props: LobbyFooterMessagesProps) {
  const isOpen = () => {
    return props.messages.length > 0
  }
  const shown = createMemo<LobbyFooterMessage[]>((previous = []) => {
    return props.messages.length > 0 ? props.messages : previous
  })

  return (
    <div inert={!isOpen()} {...attrs(styles.collapse, isOpen() && styles.open)}>
      <div {...attrs(styles.clip)}>
        <div {...attrs(styles.messages)}>
          <For each={shown()}>
            {(item) => {
              return (
                <p role={item.role} {...attrs(text.body4, styles.message)}>
                  {item.text}
                </p>
              )
            }}
          </For>
        </div>
      </div>
    </div>
  )
}

const styles = create({
  clip: {
    minHeight: 0,
    overflow: 'hidden',
  },
  collapse: {
    display: 'grid',
    gridTemplateRows: '0fr',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'grid-template-rows',
    transitionTimingFunction: 'ease-out',
  },
  message: {
    color: color.danger,
    margin: 0,
    textAlign: 'center',
  },
  // Their gap to the button lives inside, so it opens and closes with them
  messages: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    paddingBlockEnd: 10,
  },
  open: {
    gridTemplateRows: '1fr',
  },
})
