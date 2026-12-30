import { Show } from '@solidjs/web'

import { RadioGroup } from '@kobalte/core/radio-group'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, defaultMarker, when } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { ModeIconVideo } from './mode-icon-video'

import type { ModeTileProps } from './create-lobby-steps-types'

const TEAM_SIZES: Record<string, string> = { aram: '5v5', clash: '5v5', classic: '5v5', sr: '5v5' }

// Figma "Mode": the client's mode icon, lit while pressed (its hover still) and animated when picked, over its team size
// And name. Every still stays mounted, so pressing and picking crossfade instead of waiting for an image to load
export function ModeTile(props: ModeTileProps) {
  const { t } = useTranslation()

  const teamSize = () => {
    return TEAM_SIZES[props.mode.id]
  }

  return (
    <RadioGroup.Item value={props.mode.id} {...attrs(styles.item)}>
      <RadioGroup.ItemInput {...attrs(defaultMarker(), styles.input)} />

      <RadioGroup.ItemLabel {...attrs(defaultMarker(), text.body1, styles.tile)}>
        <span {...attrs(styles.iconBox)}>
          <Show when={props.mode.icon}>
            {(icon) => {
              return (
                <>
                  <img alt="" src={icon().default} {...attrs(styles.icon, props.selected && styles.hidden)} />

                  <Show when={icon().hover}>
                    {(hover) => {
                      return (
                        <img alt="" src={hover()} {...attrs(styles.icon, props.selected ? styles.hidden : styles.pressed)} />
                      )
                    }}
                  </Show>

                  <img alt="" src={icon().active} {...attrs(styles.icon, !props.selected && styles.hidden)} />

                  <Show when={props.selected ? icon().activeVideo : undefined}>
                    {(activeVideo) => {
                      return <ModeIconVideo activeVideo={activeVideo()} introVideo={icon().introVideo} />
                    }}
                  </Show>
                </>
              )
            }}
          </Show>
        </span>

        <Show when={teamSize()}>
          {(size) => {
            return <span>{size()}</span>
          }}
        </Show>

        <span {...attrs(styles.name)}>{t(props.mode.nameKey)}</span>
      </RadioGroup.ItemLabel>
    </RadioGroup.Item>
  )
}

const styles = create({
  hidden: {
    opacity: 0,
  },
  icon: {
    height: '100%',
    inset: 0,
    objectFit: 'contain',
    position: 'absolute',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
    width: '100%',
  },
  iconBox: {
    height: 116,
    position: 'relative',
    width: 116,
  },
  input: {
    height: 1,
    margin: 0,
    opacity: 0,
    position: 'absolute',
    width: 1,
  },
  item: {
    position: 'relative',
  },
  name: {
    textTransform: 'uppercase',
  },
  pressed: {
    opacity: { default: 0, [when.ancestor(':active')]: 1 },
  },
  tile: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    color: color.text,
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    minHeight: 182,
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { default: 'none', [when.siblingBefore(':focus-visible')]: 'solid' },
    outlineWidth: 2,
    textAlign: 'center',
    userSelect: 'none',
  },
})
