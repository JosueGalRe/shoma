import { attrs, create } from '@stylexjs/stylex'

import { color } from '../tokens/color.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

// The optional info badge of Tile and RoundTile: both take either both props or neither
export type TileInfoOptions =
  | { infoLabel: string; onInfoClick: (event: MouseEvent) => void }
  | { infoLabel?: never; onInfoClick?: never }

interface TileInfoProps {
  label: string
  onClick: (event: MouseEvent) => void
  style: StyleXStyles
}

// Figma "info": a shimmer-500 dot with a mana-50 outline and "i", a button of its own beside the tile's toggle
export function TileInfo(props: TileInfoProps) {
  return (
    <button
      aria-label={props.label}
      data-tile-info=""
      type="button"
      onClick={(event) => {
        props.onClick(event)
      }}
      onFocusIn={(event) => {
        event.stopPropagation()
      }}
      {...attrs(styles.info, props.style)}
    >
      <svg
        aria-hidden="true"
        fill="none"
        height={22}
        stroke="currentColor"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width={1.5}
        viewBox="0 0 24 24"
        width={22}
        {...attrs(styles.icon)}
      >
        <circle cx="12" cy="12" r="10" />

        <path d="M12 16v-4" />

        <path d="M12 8h.01" />
      </svg>
    </button>
  )
}

const styles = create({
  icon: {
    color: color.onAccent,
    fill: color.accent,
  },
  info: {
    // A 28px target around the 22px badge (WCAG's minimum is 24). A 44px one took a 48px rune's whole top-right quarter
    '::before': { content: '""', inset: -3, position: 'absolute' },
    WebkitTapHighlightColor: 'transparent',
    backgroundColor: 'transparent',
    borderWidth: 0,
    cursor: 'pointer',
    display: 'flex',
    margin: 0,
    outlineColor: color.focusRing,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 0,
    position: 'absolute',
    // Scrolled to by its focus, its ring shows whole
    scrollMargin: 8,
  },
})
