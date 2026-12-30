import { Show } from '@solidjs/web'

import { Button } from '@shoma/ui/button'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { screenFoot } from '@/components/layout/toast-feet'
import { TopBar } from '@/components/layout/top-bar'
import { useNavigationStore } from '@/core/navigation'
import { useTranslation } from '@/i18n'

import type { QuickPlayFrameProps } from './quick-play-screen-types'

// The pickers' frame, as Figma draws them: title, the picker, and CONFIRM in the "Bottom Action"
export function QuickPlayFrame(props: QuickPlayFrameProps) {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const footRef = screenFoot()

  return (
    <div {...attrs(styles.screen)}>
      <ScreenBackground />

      <TopBar
        onBack={() => {
          navigation.goBack({ screen: 'lobby' })
        }}
      />

      <main {...attrs(styles.content)}>
        <div {...attrs(styles.heading)}>
          <h1 {...attrs(text.heading2, styles.title)}>{props.title}</h1>

          <Show when={props.subtitle !== undefined}>
            <p aria-live="polite" {...attrs(text.body3, styles.subtitle)}>
              {props.subtitle}
            </p>
          </Show>
        </div>

        {props.children}
      </main>

      <footer ref={footRef} {...attrs(styles.footer)}>
        <Show when={props.hasError}>
          <p role="alert" {...attrs(text.body4, styles.error)}>
            {t('lobby.quickPlay.saveFailed')}
          </p>
        </Show>

        <Button disabled={props.confirmDisabled} onClick={props.onConfirm}>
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
    flexShrink: { '@container app (max-height: 500px)': 0, default: 1 },
    gap: { '@container app (max-height: 500px)': 12, default: 32 },
    minHeight: 0,
    overflowY: { '@container app (max-height: 500px)': 'visible', default: 'auto' },
    overscrollBehavior: 'contain',
    paddingBlockEnd: 16,
    paddingBlockStart: { '@container app (max-height: 500px)': 8, default: 16 },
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
    paddingBlock: { '@container app (max-height: 500px)': 8, default: 16 },
    paddingInline: 24,
    position: { '@container app (max-height: 500px)': 'sticky', default: 'static' },
    zIndex: { '@container app (max-height: 500px)': 1, default: 'auto' },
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
    overflowY: { '@container app (max-height: 500px)': 'auto', default: 'visible' },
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
