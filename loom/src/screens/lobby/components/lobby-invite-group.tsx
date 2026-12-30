import { For } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { Collapsible } from '@kobalte/core/collapsible'
import { Avatar } from '@shoma/ui/avatar'
import { Checkbox } from '@shoma/ui/checkbox'
import { Icon } from '@shoma/ui/icon'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import type { LobbyInviteGroupProps } from './lobby-screen-types'

// Figma "Invite" folders: a friend group that folds under its name, a checkbox per friend
export function LobbyInviteGroup(props: LobbyInviteGroupProps) {
  const [isOpen, setIsOpen] = createSignal(true)

  return (
    <Collapsible open={isOpen()} onOpenChange={setIsOpen} {...attrs(styles.root)}>
      <Collapsible.Trigger {...attrs(text.heading3Medium, styles.trigger)}>
        {props.name}

        <Icon name="arrow-down" size={20} style={[styles.chevron, !isOpen() && styles.chevronClosed]} />
      </Collapsible.Trigger>

      <Collapsible.Content {...attrs(styles.panel)}>
        <ul {...attrs(styles.list)}>
          <For
            each={props.friends}
            keyed={(friend) => {
              return friend.summonerId
            }}
          >
            {(friend) => {
              return (
                <li>
                  <Checkbox
                    checked={props.selectedIds.has(friend().summonerId)}
                    label={<Avatar online image={friend().iconUrl} name={friend().name} status={friend().status} />}
                    style={styles.row}
                    onCheckedChange={() => {
                      props.onToggle(friend().summonerId)
                    }}
                  />
                </li>
              )
            }}
          </For>
        </ul>
      </Collapsible.Content>
    </Collapsible>
  )
}

const slideDown = keyframes({
  from: { height: 0 },
  to: { height: 'var(--kb-collapsible-content-height)' },
})

const slideUp = keyframes({
  from: { height: 'var(--kb-collapsible-content-height)' },
  to: { height: 0 },
})

const styles = create({
  chevron: {
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'transform',
  },
  chevronClosed: {
    transform: 'rotate(-90deg)',
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    listStyle: 'none',
    margin: 0,
    paddingBlockStart: 16,
    paddingInline: 0,
  },
  panel: {
    animationDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    animationName: { ':is([data-closed])': slideUp, ':is([data-expanded])': slideDown, default: 'none' },
    animationTimingFunction: 'ease-out',
    overflow: 'hidden',
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
  },
  // Figma: the friend's row is 72 tall, 16 after the checkbox
  row: {
    gap: 16,
    paddingBlock: 8,
  },
  trigger: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'transparent',
    borderWidth: 0,
    color: color.text,
    cursor: 'pointer',
    display: 'flex',
    gap: 8,
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 0,
  },
})
