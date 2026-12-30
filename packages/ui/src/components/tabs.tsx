import type { JSX } from '@solidjs/web'
import { omit } from 'solid-js'

import { Tabs as BaseTabs } from '@kobalte/core/tabs'
import { attrs, create } from '@stylexjs/stylex'

import { color } from '../tokens/color.stylex'
import { font } from '../tokens/font.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface TabsProps {
  activationMode?: 'automatic' | 'manual'
  children: JSX.Element
  defaultValue?: string
  disabled?: boolean
  onValueChange?: (value: string) => void
  orientation?: 'horizontal' | 'vertical'
  style?: StyleXStyles
  value?: string
}

export function Tabs(props: TabsProps) {
  const rest = omit(props, 'onValueChange', 'style')

  return <BaseTabs {...rest} onChange={props.onValueChange} {...attrs(styles.root, props.style)} />
}

export interface TabsListProps {
  'aria-label'?: string
  children: JSX.Element
  style?: StyleXStyles
}

// The underline slides between tabs via Kobalte's Tabs.Indicator instead of jumping
export function TabsList(props: TabsListProps) {
  const rest = omit(props, 'children', 'style')

  return (
    <BaseTabs.List {...rest} {...attrs(styles.list, props.style)}>
      {props.children}

      <BaseTabs.Indicator {...attrs(styles.indicator)} />
    </BaseTabs.List>
  )
}

export interface TabProps {
  children: JSX.Element
  disabled?: boolean
  style?: StyleXStyles
  value: string
}

// Figma "Tab": Marcellus 14 uppercase, mana-400; selected turns white with a leading dot over the gradient underline
export function Tab(props: TabProps) {
  const rest = omit(props, 'style')

  return <BaseTabs.Trigger {...rest} {...attrs(styles.tab, props.style)} />
}

export interface TabsPanelProps {
  children: JSX.Element
  style?: StyleXStyles
  value: string
}

export function TabsPanel(props: TabsPanelProps) {
  const rest = omit(props, 'style')

  return <BaseTabs.Content {...rest} {...attrs(styles.panel, props.style)} />
}

const styles = create({
  indicator: {
    backgroundImage: color.primaryGradient,
    bottom: 0,
    height: 2,
    left: 0,
    position: 'absolute',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'transform, width',
    transitionTimingFunction: 'ease-out',
  },
  list: {
    display: 'flex',
    position: 'relative',
  },
  panel: {
    outlineStyle: 'none',
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
  },
  tab: {
    // Every tab keeps the dot's room, so selecting one never shifts the labels
    '::before': {
      backgroundColor: 'currentColor',
      borderRadius: '50%',
      content: '""',
      flexShrink: 0,
      height: 4,
      opacity: { ':is([data-selected])': 1, default: 0 },
      transitionDuration: '150ms',
      transitionProperty: 'opacity',
      width: 4,
    },
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
    color: { ':is([data-selected])': color.text, default: color.textLabel },
    cursor: 'pointer',
    display: 'flex',
    fontFamily: font.display,
    fontSize: '0.875rem',
    gap: 8,
    letterSpacing: '0.08rem',
    lineHeight: 1,
    margin: 0,
    outlineColor: color.focusRing,
    outlineOffset: -2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    paddingBlock: 12,
    paddingInline: 18,
    textTransform: 'uppercase',
    transitionDuration: '150ms',
    transitionProperty: 'color',
    transitionTimingFunction: 'ease-out',
    userSelect: 'none',
  },
})
