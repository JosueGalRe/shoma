import type { ReactNode } from 'react'

import { Tabs as BaseTabs } from '@base-ui/react/tabs'
import { create, props } from '@stylexjs/stylex'

import { color } from '../tokens/color.stylex'
import { font } from '../tokens/font.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export type BottomNavProps = Omit<BaseTabs.List.Props, 'className' | 'style'> & {
  // With six sections or more, so a small phone fits them all
  dense?: boolean
  style?: StyleXStyles
}

// Figma "Bottom Nav Bar": champ select's sections as tabs along the bottom edge. Goes inside `Tabs` from
// @shoma/ui/tabs with the matching `TabsPanel`s; the screen decides where it sits, over the safe area.
export function BottomNav({ dense = false, style, ...rest }: BottomNavProps) {
  return <BaseTabs.List {...rest} {...props(styles.bar, dense && styles.barDense, style)} />
}

export type BottomNavTabProps = Omit<BaseTabs.Tab.Props, 'className' | 'style'> & {
  children: ReactNode
  icon: ReactNode
}

// Figma "Bottom Tab": a 24px icon over a Marcellus 12 uppercase label, both shimmer-500 when selected
export function BottomNavTab({ children, icon, ...rest }: BottomNavTabProps) {
  return (
    <BaseTabs.Tab
      {...rest}
      className={(state) => {
        return props(styles.tab, state.active && styles.tabActive).className
      }}
    >
      {icon}

      {children}
    </BaseTabs.Tab>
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
    color: color.text,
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
  tabActive: {
    color: color.accent,
  },
})
