import { Show } from '@solidjs/web'

import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { LobbyTitleProps } from './lobby-screen-types'

// Figma lobby "Title": the mode's icon and the queue's name, in the top bar beside the back arrow. Heading 2 there rather
// Than the Figma's Heading 1, and a long name ("Clasificatoria Solo/Dúo") takes a second line instead of an ellipsis
export function LobbyTitle(props: LobbyTitleProps) {
  const { t } = useTranslation()

  function renderContent() {
    return (
      <>
        <Show when={props.iconUrl}>
          {(iconUrl) => {
            return <img alt="" draggable="false" src={iconUrl()} {...attrs(styles.icon)} />
          }}
        </Show>

        <span aria-hidden="true" {...attrs(styles.dot)} />

        <span {...attrs(text.heading2, styles.label)}>{props.label}</span>
      </>
    )
  }

  return (
    <h1 {...attrs(styles.content, styles.row)}>
      <Show fallback={renderContent()} when={props.onChangeMode}>
        <button
          aria-label={`${props.label}, ${t('lobby.changeMode')}`}
          type="button"
          onClick={() => {
            props.onChangeMode?.()
          }}
          {...attrs(styles.content, styles.button)}
        >
          {renderContent()}
        </button>
      </Show>
    </h1>
  )
}

const styles = create({
  button: {
    WebkitTapHighlightColor: 'transparent',
    backgroundColor: 'transparent',
    borderWidth: 0,
    color: 'inherit',
    cursor: 'pointer',
    flexGrow: 1,
    margin: 0,
    opacity: { ':active': 0.7, default: 1 },
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 0,
    textAlign: 'start',
    touchAction: 'manipulation',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
  },
  content: {
    alignItems: 'center',
    display: 'flex',
    gap: 8,
    minWidth: 0,
  },
  dot: {
    backgroundColor: 'currentColor',
    borderRadius: '50%',
    flexShrink: 0,
    height: 4,
    width: 4,
  },
  icon: {
    flexShrink: 0,
    height: 40,
    objectFit: 'contain',
    width: 40,
  },
  // Smaller on a small phone, where a long word ("Intermediate") would break inside
  label: {
    fontSize: { '@media (max-width: 389px)': '1.25rem', default: '1.4375rem' },
    letterSpacing: { '@media (max-width: 389px)': '0.06em', default: '0.08em' },
    minWidth: 0,
    overflowWrap: 'break-word',
  },
  row: {
    color: color.text,
    margin: 0,
  },
})
