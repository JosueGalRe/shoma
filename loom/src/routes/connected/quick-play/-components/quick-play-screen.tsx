import { Button } from '@shoma/ui/button'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { screenFoot } from '@/components/layout/toast-feet'
import { TopBar } from '@/components/layout/top-bar'

import type { QuickPlayScreenProps } from './quick-play-screen-types'

// The pickers' frame, as Figma draws them: title, the picker, and CONFIRM in the "Bottom Action"
export function QuickPlayScreen({ children, confirmDisabled, hasError, onConfirm, subtitle, title }: QuickPlayScreenProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()

  return (
    <div {...props(styles.screen)}>
      <ScreenBackground />

      <TopBar
        onBack={() => {
          void navigate({ to: '/connected/lobby' })
        }}
      />

      <main {...props(styles.content)}>
        <div {...props(styles.heading)}>
          <h1 {...props(text.heading2, styles.title)}>{title}</h1>

          {subtitle === undefined ? null : (
            <p aria-live="polite" {...props(text.body3, styles.subtitle)}>
              {subtitle}
            </p>
          )}
        </div>

        {children}
      </main>

      <footer ref={screenFoot} {...props(styles.footer)}>
        {hasError ? (
          <p role="alert" {...props(text.body4, styles.error)}>
            {t('lobby.quickPlay.saveFailed')}
          </p>
        ) : null}

        <Button disabled={confirmDisabled} onClick={onConfirm}>
          {t('createLobby.confirm')}
        </Button>
      </footer>
    </div>
  )
}

const styles = create({
  // Figma "Body": 16 above and below, 24 at the sides, 32 between its parts. Over an open keyboard it's tighter, and the
  // Whole screen scrolls behind the footer, its bar too, so a search has room for what it finds
  content: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    flexShrink: { '@media (max-height: 500px)': 0, default: 1 },
    gap: { '@media (max-height: 500px)': 12, default: 32 },
    minHeight: 0,
    overflowY: { '@media (max-height: 500px)': 'visible', default: 'auto' },
    overscrollBehavior: 'contain',
    paddingBlockEnd: 16,
    paddingBlockStart: { '@media (max-height: 500px)': 8, default: 16 },
    paddingInline: 24,
  },
  error: {
    color: color.danger,
    margin: 0,
    textAlign: 'center',
  },
  footer: {
    backgroundColor: color.background,
    bottom: 0,
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    gap: 10,
    paddingBlock: { '@media (max-height: 500px)': 8, default: 16 },
    paddingInline: 24,
    position: { '@media (max-height: 500px)': 'sticky', default: 'static' },
    zIndex: { '@media (max-height: 500px)': 1, default: 'auto' },
  },
  heading: {
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    gap: 4,
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
    overflowY: { '@media (max-height: 500px)': 'auto', default: 'visible' },
    overscrollBehavior: 'contain',
  },
  subtitle: {
    color: color.textSecondary,
    margin: 0,
    textTransform: 'uppercase',
  },
  title: {
    color: color.text,
    margin: 0,
  },
})
