import { Show } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { ChatButton } from './chat-button'

import type { TopBarProps } from './top-bar-types'

// Figma "Title" and "Top Nav": the back arrow and the screen's title (the dashboard's is the logo) on the left; on the
// Right the dashboard's gear and the chat button
export function TopBar(props: TopBarProps) {
  const { t } = useTranslation()

  return (
    <header {...attrs(styles.bar)}>
      <div {...attrs(styles.start)}>
        <Show when={Boolean(props.onBack)}>
          <IconButton
            aria-label={t('common.back')}
            disabled={props.backDisabled ?? false}
            onClick={() => {
              props.onBack?.()
            }}
          >
            <Icon name="arrow-left" />
          </IconButton>
        </Show>

        {props.title}
      </div>

      <div {...attrs(styles.actions)}>
        <Show when={Boolean(props.onOpenSettings)}>
          <IconButton
            aria-haspopup="dialog"
            aria-label={t('settings.open')}
            size="small"
            onClick={() => {
              props.onOpenSettings?.()
            }}
          >
            <Icon name="settings" />
          </IconButton>
        </Show>

        <ChatButton size={props.onBack ? 'medium' : 'small'} />
      </div>
    </header>
  )
}

const styles = create({
  actions: {
    display: 'flex',
    flexShrink: 0,
    gap: 16,
  },
  bar: {
    alignItems: 'center',
    boxSizing: 'border-box',
    display: 'flex',
    flexShrink: 0,
    gap: 16,
    justifyContent: 'space-between',
    paddingBlock: 16,
    paddingInline: 24,
  },
  start: {
    alignItems: 'center',
    display: 'flex',
    gap: 8,
    minWidth: 0,
  },
})
