import { Show } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { Collapsible } from '@kobalte/core/collapsible'
import { Icon } from '@shoma/ui/icon'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { UnreadBadge } from './unread-badge'

import type { FriendGroupProps } from '../social-types'

// Figma "Group": a list of friends that folds under its name, as the lobby's invite folders do
export function FriendGroup(props: FriendGroupProps) {
  const [isOpen, setIsOpen] = createSignal(true)
  const unread = () => {
    return props.unread ?? 0
  }

  return (
    <Collapsible open={isOpen()} onOpenChange={setIsOpen} {...attrs(styles.root)}>
      <Collapsible.Trigger {...attrs(text.heading3Medium, styles.trigger)}>
        {props.title}

        <Icon name="arrow-down" size={20} style={[styles.chevron, !isOpen() && styles.chevronClosed]} />

        {/* The client counts them on the name only while the friends are hidden */}
        <Show when={!isOpen() && unread() > 0}>
          <UnreadBadge count={unread()} />
        </Show>
      </Collapsible.Trigger>

      <Collapsible.Content {...attrs(styles.panel)}>
        <ul {...attrs(styles.list)}>{props.children}</ul>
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
  // Figma: 8 under the name and between the 72px rows
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    listStyle: 'none',
    margin: 0,
    paddingBlockStart: 8,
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
