import { Icon } from '@shoma/ui/icon'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { ROLE_ICONS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'

import type { PositionOptionProps } from './position-option-types'

// Figma "Position": the lane's icon and name; a picked one turns mana (primary) or shimmer (secondary) and wears the
// Priority diamond. The priority line keeps its height while hidden, so picking doesn't move the grid
export function PositionOption(props: PositionOptionProps) {
  const { t } = useTranslation()

  const captionText = () => {
    return props.caption === undefined
      ? t(props.priority === 'secondary' ? 'lobby.secondaryRole' : 'lobby.primaryRole')
      : props.caption
  }
  const isCaptionHidden = () => {
    return props.caption === undefined ? props.priority === null : props.caption === null
  }

  return (
    <button
      aria-pressed={props.priority !== null ? 'true' : 'false'}
      type="button"
      onClick={() => {
        props.onToggle()
      }}
      {...attrs(styles.option)}
    >
      <span {...attrs(styles.icon, props.priority && priorityColors[props.priority])}>
        <Icon name={ROLE_ICONS[props.role]} size={40} />

        <span aria-hidden="true" {...attrs(styles.badge, props.priority === null && styles.hidden)}>
          <span {...attrs(styles.badgeMark)} />
        </span>
      </span>

      <span {...attrs(text.body1, styles.label)}>{t(`lobby.roles.${props.role.toLowerCase()}`)}</span>

      <span
        aria-hidden={isCaptionHidden() ? 'true' : undefined}
        {...attrs(text.body3, styles.label, isCaptionHidden() && styles.hidden)}
      >
        {captionText()}
      </span>
    </button>
  )
}

const styles = create({
  // Figma "Priority": a mana-400 square turned into a diamond around a shimmer-50 one, past the icon's top-right corner
  badge: {
    alignItems: 'center',
    borderColor: color.textLabel,
    borderStyle: 'solid',
    borderWidth: 2,
    display: 'flex',
    height: 18,
    justifyContent: 'center',
    left: 'calc(100% + 8px)',
    position: 'absolute',
    top: -12,
    transform: 'rotate(45deg)',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
    width: 18,
  },
  badgeMark: {
    backgroundColor: color.controlMark,
    height: 8,
    width: 8,
  },
  hidden: {
    opacity: 0,
  },
  icon: {
    color: color.icon,
    display: 'flex',
    marginBlockEnd: 6,
    position: 'relative',
    transitionDuration: '150ms',
    transitionProperty: 'color',
  },
  label: {
    color: color.text,
    textTransform: 'uppercase',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
  },
  option: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    backgroundColor: { ':active': color.pressed, default: 'transparent' },
    borderWidth: 0,
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    margin: 0,
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    paddingBlock: 8,
    touchAction: 'manipulation',
    transitionDuration: '150ms',
    transitionProperty: 'background-color',
  },
})

const priorityColors = create({
  primary: { color: color.primary },
  secondary: { color: color.accent },
})
