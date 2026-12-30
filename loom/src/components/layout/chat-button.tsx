import { Show } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'

import { useUiStore } from '@/core/state/ui-store'
import { useSocialDocked } from '@/features/social/hooks/use-social-docked'
import { useUnreadChats } from '@/features/social/hooks/use-unread-chats'
import { useTranslation } from '@/i18n'

import type { ChatButtonProps } from './chat-button-types'

// The chat button that opens Social, in the Figma's Filled state while messages wait, as the client's pulses. None while
// Social is already open beside the screen
export function ChatButton(props: ChatButtonProps) {
  const { t } = useTranslation()
  const ui = useUiStore()
  const unread = useUnreadChats()
  const docked = useSocialDocked()

  return (
    <Show when={!docked()}>
      <IconButton
        aria-haspopup="dialog"
        aria-label={unread.total > 0 ? t('social.openUnread', { count: unread.total }) : t('social.open')}
        size={props.size ?? 'medium'}
        variant={unread.total > 0 ? 'filled' : 'default'}
        onClick={() => {
          ui.setSocialOpen(true)
        }}
      >
        <Icon name={unread.total > 0 ? 'chat-filled' : 'chat'} />
      </IconButton>
    </Show>
  )
}
