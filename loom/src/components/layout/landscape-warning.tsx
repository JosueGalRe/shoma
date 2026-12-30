import { Portal } from '@solidjs/web'
import { createEffect, createSignal, onSettled, Show } from 'solid-js'

import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { getIsLandscapeMobile, subscribeToOrientationChanges } from './landscape-warning-utils'

export function LandscapeWarning() {
  const { t } = useTranslation()
  const [showWarning, setShowWarning] = createSignal(getIsLandscapeMobile())

  onSettled(() => {
    setShowWarning(getIsLandscapeMobile())

    return subscribeToOrientationChanges(() => {
      setShowWarning(getIsLandscapeMobile())
    })
  })

  // The caret and its handle are drawn over everything: no field is typed in under it
  createEffect(showWarning, (isShown) => {
    const focused = document.activeElement

    if (isShown && (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement)) {
      focused.blur()
    }
  })

  // Beside the sheets, which open out of the app's own layers
  return (
    <Show when={showWarning()}>
      <Portal mount={document.body}>
        {/* Kobalte marks body siblings aria-hidden and disables body pointer events while a sheet is open */}
        <div data-kb-top-layer="" {...attrs(styles.overlay)}>
          <svg
            aria-hidden="true"
            fill="none"
            height="40"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            viewBox="0 0 24 24"
            width="40"
            {...attrs(styles.icon)}
          >
            <rect height="20" rx="2" width="12" x="6" y="2" />

            <path d="M12 18h.01" />
          </svg>

          <h2 {...attrs(text.heading2, styles.title)}>{t('layout.rotateDeviceTitle')}</h2>

          <p {...attrs(text.body2, styles.body)}>{t('layout.rotateDeviceBody')}</p>
        </div>
      </Portal>
    </Show>
  )
}

const styles = create({
  body: {
    color: color.textSecondary,
    margin: 0,
    maxWidth: 320,
  },
  icon: {
    color: color.accent,
  },
  overlay: {
    alignItems: 'center',
    backgroundColor: color.background,
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    inset: 0,
    justifyContent: 'center',
    padding: 24,
    pointerEvents: 'auto',
    position: 'fixed',
    textAlign: 'center',
    // Over the sheets (40) and their lists (45). The toasts (50) and the modals (60), such as a match found, stay over it
    zIndex: 48,
  },
  title: {
    color: color.text,
    margin: 0,
  },
})
