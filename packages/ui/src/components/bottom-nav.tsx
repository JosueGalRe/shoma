import type { JSX } from '@solidjs/web'
import { omit } from 'solid-js'

import { Tabs as BaseTabs } from '@kobalte/core/tabs'
import { attrs, create } from '@stylexjs/stylex'

import { color } from '../tokens/color.stylex'
import { font } from '../tokens/font.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface BottomNavProps {
  'aria-label'?: string
  children: JSX.Element
  // With six sections or more, so a small phone fits them all
  dense?: boolean
  style?: StyleXStyles
}

// Figma "Bottom Nav Bar": champ select's sections as tabs along the bottom edge. Goes inside `Tabs` from
// @shoma/ui/tabs with the matching `TabsPanel`s; the screen decides where it sits, over the safe area.
export function BottomNav(props: BottomNavProps) {
  const rest = omit(props, 'dense', 'style')

  return <BaseTabs.List {...rest} {...attrs(styles.bar, props.dense && styles.barDense, props.style)} />
}

export interface BottomNavTabProps {
  children: JSX.Element
  disabled?: boolean
  icon: JSX.Element
  value: string
}

// Figma "Bottom Tab": a 24px icon over a Marcellus 12 uppercase label, both shimmer-500 when selected
export function BottomNavTab(props: BottomNavTabProps) {
  const rest = omit(props, 'children', 'icon')

  return (
    <BaseTabs.Trigger {...rest} {...attrs(styles.tab)}>
      {props.icon}

      {props.children}
    </BaseTabs.Trigger>
  )
}

const styles = create({
  bar: {
    backgroundColor: color.background,
    borderTopColor: color.focusRing,
    borderTopStyle: 'solid',
    borderTopWidth: 1,
    boxSizing: 'border-box',
    display: 'flex',
    gap: 2,
    width: '100%',
  },
  barDense: {
    '--bottom-nav-font-size': { '@media (min-width: 380px)': '0.6875rem', default: '0.625rem' },
    '--bottom-nav-letter-spacing': '0.02rem',
    '--bottom-nav-padding-inline': '2px',
    gap: 0,
  },
  tab: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderRadius: 4,
    borderWidth: 0,
    color: { ':is([data-selected])': color.accent, default: color.text },
    cursor: 'pointer',
    display: 'flex',
    // Each tab takes its label's width and they share the rest, as the Figma's hug-then-fill tabs do
    flexBasis: 'auto',
    flexDirection: 'column',
    flexGrow: 1,
    fontFamily: font.display,
    fontSize: 'var(--bottom-nav-font-size, 0.75rem)',
    gap: 4,
    justifyContent: 'center',
    letterSpacing: 'var(--bottom-nav-letter-spacing, 0.08rem)',
    lineHeight: '14px',
    margin: 0,
    minWidth: 0,
    outlineColor: color.focusRing,
    outlineOffset: -2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    paddingBlock: 8,
    paddingInlineEnd: 'var(--bottom-nav-padding-inline, 8px)',
    paddingInlineStart: 'var(--bottom-nav-padding-inline, 8px)',
    textTransform: 'uppercase',
    touchAction: 'manipulation',
    transitionDuration: '150ms',
    transitionProperty: 'color',
    transitionTimingFunction: 'ease-out',
    userSelect: 'none',
    whiteSpace: 'nowrap',
  },
})
