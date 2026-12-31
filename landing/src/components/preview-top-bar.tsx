import { Show } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { MessageBubble } from '@shoma/ui/message-bubble'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'

interface PreviewTopBarProps {
  readonly onBack?: () => void
}

export function PreviewTopBar(props: PreviewTopBarProps) {
  const messages = useMessages()
  const [chat, setChat] = createSignal(false)

  return (
    <div {...attrs(styles.bar)}>
      <Show when={props.onBack} fallback={<Icon name="arrow-left" style={styles.back} />}>
        {(onBack) => {
          return (
            <IconButton
              aria-label={messages().loom.back}
              onClick={() => {
                onBack()()
              }}
            >
              <Icon name="arrow-left" />
            </IconButton>
          )
        }}
      </Show>

      <IconButton
        aria-expanded={chat() ? 'true' : 'false'}
        aria-label={messages().loom.partyChat}
        onClick={() => {
          setChat(!chat())
        }}
      >
        <Icon name={chat() ? 'close' : 'chat'} />
      </IconButton>

      <Show when={chat()}>
        <div {...attrs(styles.chat)}>
          <span {...attrs(text.marcellus16)}>{messages().loom.partyChat}</span>

          <MessageBubble variant="received">{messages().loom.chat[0]}</MessageBubble>

          <MessageBubble variant="sent">{messages().loom.chat[1]}</MessageBubble>
        </div>
      </Show>
    </div>
  )
}

const styles = create({
  back: { marginInlineStart: 8 },
  bar: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    justifyContent: 'space-between',
    paddingBlock: 16,
    paddingInline: 24,
    position: 'relative',
    zIndex: 1,
  },
  chat: {
    backgroundColor: color.sheet,
    borderColor: color.border,
    borderWidth: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    padding: 16,
    position: 'absolute',
    right: 24,
    top: 64,
    width: 280,
  },
})
