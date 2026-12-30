import { Show } from '@solidjs/web'

import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { ROLE_ICONS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'

import { LobbySlot } from './lobby-slot'

import type { LobbyRoleTileProps } from './lobby-screen-types'

// Figma lobby "Champions" frame: a position slot, dotted while unpicked and with the shimmer edge once picked.
// The local player's open Select Position
export function LobbyRoleTile(props: LobbyRoleTileProps) {
  const { t } = useTranslation()
  const label = () => {
    return `${t(props.priority === 'primary' ? 'lobby.primaryRole' : 'lobby.secondaryRole')}: ${t(
      `lobby.roles.${props.role.toLowerCase()}`,
    )}`
  }

  return (
    <Show
      when={props.onClick}
      fallback={
        <div aria-label={label()} role="img" {...attrs(styles.frame)}>
          <LobbySlot icon={ROLE_ICONS[props.role]} picked={props.role !== 'UNSELECTED'} />
        </div>
      }
    >
      <button
        aria-label={label()}
        type="button"
        onClick={() => {
          props.onClick?.()
        }}
        {...attrs(styles.frame, styles.button)}
      >
        <LobbySlot icon={ROLE_ICONS[props.role]} picked={props.role !== 'UNSELECTED'} />
      </button>
    </Show>
  )
}

const styles = create({
  button: {
    WebkitTapHighlightColor: 'transparent',
    borderWidth: 0,
    cursor: 'pointer',
    margin: 0,
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    touchAction: 'manipulation',
  },
  frame: {
    backgroundColor: { ':active': color.pressed, default: color.sheet },
    display: 'block',
    flexShrink: 0,
    padding: 8,
    transitionDuration: '150ms',
    transitionProperty: 'background-color',
  },
})
