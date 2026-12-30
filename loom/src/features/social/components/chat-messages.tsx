import { For, Show } from '@solidjs/web'
import { createEffect, createMemo, createSignal, onSettled } from 'solid-js'

import { Avatar } from '@shoma/ui/avatar'
import { MessageBubble } from '@shoma/ui/message-bubble'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useLatestDdragonVersion } from '@/core/http/ddragon'
import { readQueryData } from '@/core/query-utils'
import { useTranslation } from '@/i18n'

import { formatChatDay, formatMessageTime, startsChatDay } from '../lib/chat-utils'
import { profileIconUrl } from '../lib/friend-utils'

import { SocialEmpty } from './social-empty'

import type { ChatMessagesProps } from '../social-types'

// Within this of the end still counts as reading the newest message
const BOTTOM_SLACK_PX = 8

// Figma "Grupo" (113:5170) for every chat, 1:1 included: each message by its sender's picture, the local player's own
// On their side, newest at the bottom. Each bubble carries its time and each day opens under its name
export function ChatMessages(props: ChatMessagesProps) {
  const { i18n, t } = useTranslation()
  const [language, setLanguage] = createSignal(i18n.resolvedLanguage ?? i18n.language)
  const ddragonVersionQuery = useLatestDdragonVersion()
  const [listElement, setListElement] = createSignal<HTMLDivElement | null>(null)
  const messageCount = createMemo(() => {
    return props.messages.length
  })
  let isAtBottom = true
  // "Hoy" and "Ayer" as of when the chat opened; one left open past midnight keeps them until it's opened again
  const now = Date.now()

  function onLanguageChanged(nextLanguage: string) {
    setLanguage(nextLanguage)
  }

  onSettled(() => {
    i18n.on('languageChanged', onLanguageChanged)

    return () => {
      i18n.off('languageChanged', onLanguageChanged)
    }
  })

  // Keeps the newest message in view as they come and when the chat opens
  createEffect(
    () => {
      return { count: messageCount(), list: listElement() }
    },
    ({ count, list }) => {
      if (list && count > 0) {
        list.scrollTop = list.scrollHeight
      }
    },
  )

  // The keyboard shrinks the list from below: the newest message stays in view if it was
  createEffect(listElement, (list) => {
    if (!list || typeof ResizeObserver === 'undefined') {
      return undefined
    }

    const observer = new ResizeObserver(() => {
      if (isAtBottom) {
        list.scrollTop = list.scrollHeight
      }
    })

    observer.observe(list)

    return () => {
      observer.disconnect()
    }
  })

  return (
    <div
      ref={setListElement}
      onScroll={(event) => {
        const list = event.currentTarget

        isAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < BOTTOM_SLACK_PX
      }}
      {...attrs(styles.list)}
    >
      <Show when={props.messages.length === 0 && !props.isLoading}>
        <SocialEmpty poro="question" style={styles.empty}>
          {t('social.chat.empty')}
        </SocialEmpty>
      </Show>

      <ol {...attrs(styles.messages)}>
        <For
          each={props.messages}
          keyed={(message) => {
            return message.id
          }}
        >
          {(message, index) => {
            const previous = () => {
              return props.messages[index() - 1]
            }
            const isNewDay = () => {
              return startsChatDay(previous()?.timestamp, message().timestamp)
            }
            const dateTime = () => {
              return new Date(message().timestamp).toISOString()
            }

            return (
              <li
                {...attrs(
                  styles.message,
                  previous() && (isNewDay() || previous()?.isOutgoing !== message().isOutgoing) && styles.turn,
                )}
              >
                <Show when={isNewDay()}>
                  <time datetime={dateTime()} {...attrs(text.body4, styles.day)}>
                    {formatChatDay(message().timestamp, now, language())}
                  </time>
                </Show>

                <div {...attrs(styles.row, message().isOutgoing && styles.rowSent)}>
                  <Avatar
                    image={profileIconUrl(
                      readQueryData(ddragonVersionQuery),
                      message().isOutgoing ? props.ownIconId : message().senderIconId,
                    )}
                    name={message().senderName ?? ''}
                    size="small"
                  />

                  <MessageBubble variant={message().isOutgoing ? 'sent' : 'received'}>
                    {message().text}

                    <time datetime={dateTime()} {...attrs(styles.time)}>
                      {formatMessageTime(message().timestamp, language())}
                    </time>
                  </MessageBubble>
                </div>
              </li>
            )
          }}
        </For>
      </ol>
    </div>
  )
}

const styles = create({
  // Not in the Figma, which draws no dates: a quiet line over each day of the conversation
  day: {
    alignSelf: 'center',
    color: color.textMuted,
    marginBlockEnd: 16,
  },
  empty: {
    marginBlock: 'auto',
  },
  // Native scroll, not ScrollArea: it has to jump to the newest message, which needs the scroll box itself
  list: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingInline: 24,
  },
  message: {
    display: 'flex',
    flexDirection: 'column',
  },
  // The messages sit at the bottom until they fill the screen
  messages: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    listStyle: 'none',
    margin: 0,
    marginBlockStart: 'auto',
    padding: 0,
  },
  // Figma "Grupo": the 32px picture 8 from the bubble, on the sender's side, by its squared corner
  row: {
    alignItems: 'flex-end',
    display: 'flex',
    gap: 8,
  },
  rowSent: {
    flexDirection: 'row-reverse',
  },
  // Not in the Figma either: the time under the text, small and at the bubble's end, as the old chat had it
  time: {
    display: 'block',
    fontSize: '0.625rem',
    lineHeight: 1.2,
    marginBlockStart: 2,
    textAlign: 'end',
  },
  // Figma: 32 between one side's messages and the other's
  turn: {
    marginBlockStart: 24,
  },
})
