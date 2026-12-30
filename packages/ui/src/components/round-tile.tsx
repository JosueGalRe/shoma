import { Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'

import { ToggleGroup } from '@kobalte/core/toggle-group'
import { attrs, create, defaultMarker, when } from '@stylexjs/stylex'

import { color } from '../tokens/color.stylex'

import { FadeImage } from './fade-image'
import { TileInfo } from './tile-info'

import type { TileInfoOptions } from './tile-info'
import type { StyleXStyles } from '@stylexjs/stylex'

export type RoundTileProps = TileInfoOptions & {
  disabled?: boolean
  // The art's URL, or the art itself (e.g. an inline SVG, which stays sharp at any size)
  image: JSX.Element | string
  // The accessible name; round tiles show no text
  label: string
  size?: 'default' | 'medium' | 'small'
  style?: StyleXStyles
  value: string
}

// Figma "Slot" (Slots/Rounded): a rune or rune path in the rune editor. Goes in a TileGroup like Tile. Selected
// (Figma State=Active), it gets a 2px shimmer ring past a background-colored gap and four arcs inside the edge.
export function RoundTile(props: RoundTileProps) {
  const size = () => {
    return props.size ?? 'default'
  }

  return (
    <div {...attrs(styles.root, sizes[size()], props.style)}>
      <ToggleGroup.Item
        aria-label={props.label}
        disabled={props.disabled ?? false}
        value={props.value}
        {...attrs(defaultMarker(), styles.tile)}
      >
        <Show
          when={typeof props.image === 'string' ? props.image : undefined}
          fallback={
            <span aria-hidden="true" {...attrs(styles.image, styles.art)}>
              {props.image}
            </span>
          }
        >
          {(src) => {
            return <FadeImage src={src()} style={styles.image} />
          }}
        </Show>

        <span aria-hidden="true" {...attrs(styles.arcs)} />
      </ToggleGroup.Item>

      <Show when={props.infoLabel}>
        {(infoLabel) => {
          return (
            <TileInfo
              label={infoLabel()}
              style={styles.info}
              onClick={(event) => {
                props.onInfoClick?.(event)
              }}
            />
          )
        }}
      </Show>
    </div>
  )
}

const styles = create({
  // A 1px ring cut at the top, right, bottom and left, leaving an arc in each quarter
  arcs: {
    borderColor: color.accent,
    borderRadius: '50%',
    borderStyle: 'solid',
    borderWidth: 1,
    inset: 2,
    maskImage: 'repeating-conic-gradient(from -12deg, transparent 0 24deg, #000 24deg 90deg)',
    opacity: { default: 0, [when.ancestor('[data-pressed]')]: 1 },
    pointerEvents: 'none',
    position: 'absolute',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
  },
  art: {
    alignItems: 'center',
    display: 'flex',
    justifyContent: 'center',
  },
  image: {
    borderRadius: '50%',
    display: 'block',
    height: '100%',
    objectFit: 'cover',
    width: '100%',
  },
  // The badge on the top-right of the circle, a separate button
  info: {
    right: -4,
    top: -4,
  },
  root: {
    flexShrink: 0,
    position: 'relative',
  },
  tile: {
    WebkitTapHighlightColor: 'transparent',
    backgroundColor: 'transparent',
    borderRadius: '50%',
    borderWidth: 0,
    boxShadow: {
      ':is([data-pressed])': `0 0 0 3px ${color.background}, 0 0 0 5px ${color.accent}`,
      default: `0 0 0 0 ${color.background}, 0 0 0 0 ${color.accent}`,
    },
    cursor: { ':is([data-disabled])': 'default', default: 'pointer' },
    display: 'block',
    // Not in the Figma: greyed out like a disabled Tile
    filter: { ':is([data-disabled])': 'grayscale(1)', default: 'none' },
    height: '100%',
    margin: 0,
    opacity: { ':is([data-disabled])': 0.4, default: 1 },
    outlineColor: color.focusRing,
    outlineOffset: 7,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 0,
    position: 'relative',
    touchAction: 'manipulation',
    transitionDuration: '150ms',
    transitionProperty: 'box-shadow, opacity, filter',
    transitionTimingFunction: 'ease-out',
    userSelect: 'none',
    width: '100%',
  },
})

// Figma Size=Default (and Large, the same 80px), Medium and Small
const sizes = create({
  default: { height: 80, width: 80 },
  medium: { height: 64, width: 64 },
  small: { height: 48, width: 48 },
})
