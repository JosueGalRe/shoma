import { Show } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { attrs, create } from '@stylexjs/stylex'

import { useUiStore } from '@/core/state/ui-store'
import { useTranslation } from '@/i18n'

import { ChatButton } from './chat-button'

import type { TopBarProps } from './top-bar-types'

// Figma "Title" and "Top Nav": the back arrow and the screen's title (the dashboard's is the logo) on the left; on the
// Right the settings gear and the chat button
export function TopBar(props: TopBarProps) {
  const { t } = useTranslation()
  const ui = useUiStore()
  const actionSize = () => {
    return props.onBack ? 'medium' : 'small'
  }
  const showSettings = () => {
    return props.showSettings !== false
  }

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

      <div {...attrs(styles.actions, Boolean(props.onBack) && styles.actionsMedium)}>
        <Show when={showSettings()}>
          <IconButton
            aria-haspopup="dialog"
            aria-label={t('settings.open')}
            size={actionSize()}
            onClick={() => {
              if (props.onOpenSettings) {
                props.onOpenSettings()

                return
              }

              ui.setSettingsOpen(true)
            }}
          >
            <Icon name="settings" />
          </IconButton>
        </Show>

        <ChatButton size={actionSize()} />
      </div>
    </header>
  )
}

const styles = create({
  actions: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: 16,
  },
  // Medium IconButtons pad 4px more on each side than small ones, so 8px keeps the same 24px visual gap between icons
  actionsMedium: {
    gap: 8,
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
