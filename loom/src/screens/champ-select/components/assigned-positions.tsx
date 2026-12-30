import { For } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { ScreenEdges } from '@/components/layout/screen-edges'
import { readRole } from '@/core/lcu/parsers/lobby'
import { ROLE_ICONS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'

import type { AssignedPositionsProps } from './champ-select-screen-types'

// Figma "You were assigned": the player's position and the team's over the map, as champ select opens
export function AssignedPositions(props: AssignedPositionsProps) {
  const { t } = useTranslation()
  const localRole = createMemo(() => {
    const local = props.members.find((member) => {
      return member.cellId === props.localCellId
    })

    return readRole(local?.assignedPosition?.toUpperCase())
  })

  return (
    <div aria-hidden={props.open ? 'false' : 'true'} inert={!props.open} {...attrs(styles.root, !props.open && styles.closed)}>
      <ScreenBackground image={props.mapUrl} />

      <ScreenEdges />

      <div {...attrs(styles.title)}>
        <h2 {...attrs(text.heading2, styles.assigned)}>{t('champSelect.youWereAssigned')}</h2>

        <p {...attrs(text.heading1Bold, styles.role)}>{t(`lobby.roles.${localRole().toLowerCase()}`)}</p>
      </div>

      <ul {...attrs(styles.members)}>
        <For each={props.members}>
          {(member) => {
            const role = () => {
              return readRole(member.assignedPosition?.toUpperCase())
            }

            return (
              <li {...attrs(styles.member)}>
                <span {...attrs(styles.avatar)}>
                  <Icon name={ROLE_ICONS[role()]} size={32} />
                </span>

                <span {...attrs(text.body1, styles.position)}>{t(`lobby.roles.${role().toLowerCase()}`)}</span>

                <span {...attrs(text.body3, styles.name)}>{member.gameName || t('champSelect.hiddenSummoner')}</span>
              </li>
            )
          }}
        </For>
      </ul>
    </div>
  )
}

const styles = create({
  assigned: {
    '::after': { backgroundColor: 'currentColor', borderRadius: '50%', content: '""', flexShrink: 0, height: 4, width: 4 },
    '::before': { backgroundColor: 'currentColor', borderRadius: '50%', content: '""', flexShrink: 0, height: 4, width: 4 },
    alignItems: 'center',
    display: 'flex',
    gap: 8,
    margin: 0,
    textTransform: 'uppercase',
  },
  // Figma "Avatar": 56px, navy with a 1px mana-300 edge, here around the position's icon
  avatar: {
    alignItems: 'center',
    backgroundColor: color.background,
    borderColor: color.focusRing,
    borderRadius: '50%',
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    color: color.text,
    display: 'flex',
    height: 56,
    justifyContent: 'center',
    marginBlock: 8,
    width: 56,
  },
  closed: {
    opacity: 0,
    pointerEvents: 'none',
  },
  member: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    width: 'calc((100% - 32px) / 3)',
  },
  // Figma: 112 wide, 16 apart, three then two; a small phone narrows them to keep the three
  members: {
    columnGap: 16,
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    justifyContent: 'center',
    listStyle: 'none',
    margin: 0,
    marginInline: 'auto',
    maxWidth: 368,
    padding: 0,
    rowGap: 16,
    width: '100%',
  },
  name: {
    color: color.text,
    maxWidth: '100%',
    overflow: 'hidden',
    textAlign: 'center',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  position: {
    color: color.text,
    textTransform: 'uppercase',
  },
  role: {
    margin: 0,
    textTransform: 'uppercase',
  },
  root: {
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    gap: 82,
    inset: 0,
    overflowY: 'auto',
    paddingBlockEnd: 'calc(16px + env(safe-area-inset-bottom))',
    paddingBlockStart: 131,
    paddingInline: 8,
    position: 'fixed',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '300ms' },
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
    zIndex: 2,
  },
  title: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    gap: 8,
  },
})
