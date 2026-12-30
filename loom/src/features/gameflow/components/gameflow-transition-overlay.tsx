import { Show } from '@solidjs/web'

import { Loader } from '@shoma/ui/loader'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { getGameflowTransitionLabel } from './gameflow-transition-overlay-utils'

import type { GameflowTransitionOverlayProps } from './gameflow-transition-overlay-types'

export function GameflowTransitionOverlay(props: GameflowTransitionOverlayProps) {
  const { t } = useTranslation()
  const label = () => {
    return getGameflowTransitionLabel(props.targetRoute, t)
  }

  return (
    <Show when={props.isOpen}>
      <output aria-busy="true" aria-live="polite" {...attrs(styles.backdrop)}>
        <span aria-hidden="true">
          <Loader aria-label={label()} />
        </span>

        <p {...attrs(text.body2, styles.label)}>{label()}</p>
      </output>
    </Show>
  )
}

const styles = create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: color.overlay,
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    inset: 0,
    justifyContent: 'center',
    padding: 16,
    position: 'fixed',
    zIndex: 40,
  },
  label: {
    color: color.text,
    margin: 0,
    textAlign: 'center',
  },
})
