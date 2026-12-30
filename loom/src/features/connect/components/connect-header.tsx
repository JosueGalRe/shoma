import { Show } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { focusOnMount } from '../focus-utils'

import type { ConnectHeaderProps } from './connect-header-types'

// Figma "Title" (480:15376): TopBar's shape without its chat button, which needs a session
export function ConnectHeader(props: ConnectHeaderProps) {
  const { t } = useTranslation()

  return (
    <header {...attrs(styles.header)}>
      <IconButton
        aria-label={t('common.back')}
        onClick={() => {
          props.onBack()
        }}
      >
        <Icon name="arrow-left" />
      </IconButton>

      <Show when={props.title}>
        {(title) => {
          return (
            <h1 ref={focusOnMount} tabindex={-1} {...attrs(text.heading1, styles.title)}>
              {title()}
            </h1>
          )
        }}
      </Show>
    </header>
  )
}

const styles = create({
  header: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: 8,
    paddingBlock: 16,
    paddingInline: 24,
  },
  title: {
    minWidth: 0,
    outlineStyle: 'none',
  },
})
