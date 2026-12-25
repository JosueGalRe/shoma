import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import { focusOnMount } from '../focus-utils'

import type { ConnectHeaderProps } from './connect-header-types'

// Figma "Title" (480:15376): TopBar's shape without its chat button, which needs a session
export function ConnectHeader({ onBack, title }: ConnectHeaderProps) {
  const { t } = useTranslation()

  return (
    <header {...props(styles.header)}>
      <IconButton aria-label={t('common.back')} onClick={onBack}>
        <Icon name="arrow-left" />
      </IconButton>

      {title ? (
        <h1 ref={focusOnMount} tabIndex={-1} {...props(text.heading1, styles.title)}>
          {title}
        </h1>
      ) : null}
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
