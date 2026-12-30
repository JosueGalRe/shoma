import { Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import { createSignal, omit } from 'solid-js'

import { ToggleGroup } from '@kobalte/core/toggle-group'
import { attrs, create, defaultMarker, when } from '@stylexjs/stylex'

import { text } from '../text'
import { color } from '../tokens/color.stylex'

import { FadeImage } from './fade-image'
import { TileInfo } from './tile-info'

import type { TileInfoOptions } from './tile-info'
import type { StyleXStyles } from '@stylexjs/stylex'

export interface TileGroupProps {
  'aria-label'?: string
  'aria-labelledby'?: string
  children: JSX.Element
  defaultValue?: readonly string[]
  disabled?: boolean
  multiple?: boolean
  onValueChange?: (value: string[]) => void
  orientation?: 'horizontal' | 'vertical'
  style?: StyleXStyles
  value?: readonly string[]
}

// Kobalte moves focus to the collection's edge on Tab, skipping the independent info buttons.
function preserveTabOrder(group: HTMLElement) {
  group.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab' && group.querySelector('[data-tile-info]')) {
        event.stopPropagation()
      }
    },
    { capture: true },
  )
}

// Single choice by default (champions), `multiple` for picks like the two summoner spells. Arrow keys move between tiles.
export function TileGroup(props: TileGroupProps) {
  const rest = omit(props, 'defaultValue', 'multiple', 'onValueChange', 'style', 'value')

  return (
    <Show
      when={props.multiple}
      fallback={
        <ToggleGroup
          {...rest}
          ref={preserveTabOrder}
          defaultValue={props.defaultValue?.[0]}
          value={props.value === undefined ? undefined : (props.value[0] ?? null)}
          onChange={(next) => {
            props.onValueChange?.(next === null ? [] : [next])
          }}
          {...attrs(styles.group, props.style)}
        />
      }
    >
      <ToggleGroup
        {...rest}
        ref={preserveTabOrder}
        multiple
        defaultValue={props.defaultValue ? [...props.defaultValue] : undefined}
        value={props.value ? [...props.value] : undefined}
        onChange={(next) => {
          props.onValueChange?.(next)
        }}
        {...attrs(styles.group, props.style)}
      />
    </Show>
  )
}

export type TileProps = TileInfoOptions & {
  disabled?: boolean
  // Treat an image that fails to load like an empty image
  fallbackToLabel?: boolean
  image: string
  // Only for screen readers, where something beside the tile already names it
  labelHidden?: boolean
  // Names the tile and shows over the image while selected, or always in place of one that's ''
  label: string
  // `lazy` in long lists
  loading?: 'lazy'
  size?: 'default' | 'large'
  // Other sizes the screens use (40, 56, 173): set width and height here
  style?: StyleXStyles
  value: string
}

// Figma "Champions" (Slots/Square/Filled): champion, spell and skin art with a shimmer-300 edge.
// Selected: a shimmer ring past a background-colored gap, bracket corners and the name over a fade at the bottom.
export function Tile(props: TileProps) {
  const [failedSrc, setFailedSrc] = createSignal<string | undefined>(undefined)

  const image = () => {
    return props.fallbackToLabel && failedSrc() === props.image ? '' : props.image
  }
  const size = () => {
    return props.size ?? 'default'
  }
  const labelHidden = () => {
    return props.labelHidden ?? false
  }

  return (
    <div {...attrs(styles.root, sizes[size()], props.style)}>
      <ToggleGroup.Item
        aria-label={labelHidden() || !image() ? props.label : undefined}
        disabled={props.disabled ?? false}
        value={props.value}
        {...attrs(defaultMarker(), styles.tile)}
      >
        <Show when={image()}>
          {(src) => {
            return (
              <FadeImage
                loading={props.loading}
                src={src()}
                style={styles.image}
                onError={
                  props.fallbackToLabel
                    ? (failed) => {
                        setFailedSrc(failed)
                      }
                    : undefined
                }
              />
            )
          }}
        </Show>

        <span aria-hidden="true" {...attrs(styles.corner, styles.topLeft)} />

        <span aria-hidden="true" {...attrs(styles.corner, styles.topRight)} />

        <span aria-hidden="true" {...attrs(styles.corner, styles.bottomLeft)} />

        <span aria-hidden="true" {...attrs(styles.corner, styles.bottomRight)} />

        <Show when={!(labelHidden() && image())}>
          <span {...attrs(text.marcellus13, styles.name, !image() && styles.nameAlone)}>{props.label}</span>
        </Show>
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
  bottomLeft: { borderBottomWidth: 1, borderLeftWidth: 1, bottom: 4, left: 4 },
  bottomRight: { borderBottomWidth: 1, borderRightWidth: 1, bottom: 4, right: 4 },
  // Shown while selected; arms a third of each side long, as the Figma draws them at both sizes
  corner: {
    borderColor: color.accent,
    borderStyle: 'solid',
    borderWidth: 0,
    height: '33%',
    opacity: { default: 0, [when.ancestor('[data-pressed]')]: 1 },
    pointerEvents: 'none',
    position: 'absolute',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
    width: '33%',
  },
  group: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 16,
  },
  image: {
    display: 'block',
    height: '100%',
    objectFit: 'cover',
    width: '100%',
  },
  // The badge on the top-right corner, a separate button. Its target takes the 12px and 16px the grids leave around the
  // Tile, up to the next ones, and a corner of its own
  info: {
    '::before': { inset: '-6px -2px -12px -12px' },
    right: -10,
    top: -10,
  },
  name: {
    backgroundImage: `linear-gradient(to top, rgb(12 21 30 / 80%) 54%, rgb(12 21 30 / 4%))`,
    bottom: 0,
    color: color.text,
    insetInline: 0,
    opacity: { default: 0, [when.ancestor('[data-pressed]')]: 1 },
    overflow: 'hidden',
    paddingInline: 4,
    position: 'absolute',
    textAlign: 'center',
    textOverflow: 'ellipsis',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
    whiteSpace: 'nowrap',
  },
  nameAlone: {
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    backgroundImage: 'none',
    display: '-webkit-box',
    height: 'fit-content',
    insetBlock: 0,
    marginBlock: 'auto',
    maxHeight: '100%',
    opacity: 1,
    overflowWrap: 'anywhere',
    whiteSpace: 'normal',
  },
  root: {
    flexShrink: 0,
    position: 'relative',
  },
  tile: {
    // The 1px edge sits over the art, as the Figma's inside stroke does
    '::after': {
      borderColor: { ':is([data-pressed])': 'transparent', default: color.tileBorder },
      borderStyle: 'solid',
      borderWidth: 1,
      content: '""',
      inset: 0,
      pointerEvents: 'none',
      position: 'absolute',
      transitionDuration: '150ms',
      transitionProperty: 'border-color',
    },
    WebkitTapHighlightColor: 'transparent',
    backgroundColor: color.surface,
    borderWidth: 0,
    // Gap in the page background, then the 2px ring the Figma's 5px outside stroke leaves visible
    boxShadow: {
      ':is([data-pressed])': `0 0 0 3px ${color.background}, 0 0 0 5px ${color.accent}`,
      default: `0 0 0 0 ${color.background}, 0 0 0 0 ${color.accent}`,
    },
    cursor: { ':is([data-disabled])': 'default', default: 'pointer' },
    display: 'block',
    // Not in the Figma: greyed out for champions that can't be picked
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
  topLeft: { borderLeftWidth: 1, borderTopWidth: 1, left: 4, top: 4 },
  topRight: { borderRightWidth: 1, borderTopWidth: 1, right: 4, top: 4 },
})

// Figma Size=Default and Size=Large (skins)
const sizes = create({
  default: { height: 80, width: 80 },
  large: { height: 105, width: 175 },
})
