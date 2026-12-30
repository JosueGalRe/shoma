import { For, Show } from '@solidjs/web'
import { createUniqueId } from 'solid-js'

import { FadeImage } from '@shoma/ui/fade-image'
import { attrs, create } from '@stylexjs/stylex'

import { RUNE_SHARDS } from './rune-shards'

export interface RuneShardIconProps {
  iconUrl: string
  perkId: number
}

// A stat shard from its vector, so it stays sharp at the tile's size.
// One without a vector keeps game data's icon at 32px, the only size it comes in
export function RuneShardIcon(props: RuneShardIconProps) {
  const id = createUniqueId()
  const shard = () => {
    return RUNE_SHARDS[props.perkId]
  }

  return (
    <Show when={shard()} fallback={<FadeImage src={props.iconUrl} style={styles.fallback} />}>
      {(currentShard) => {
        return (
          <svg viewBox="0 0 32 32" {...attrs(styles.icon)}>
            <For each={currentShard().parts}>
              {(part, index) => {
                const gradientId = () => {
                  return `${id}${index()}`
                }
                const paint = () => {
                  return part.fade ? `url(#${gradientId()})` : currentShard().color
                }

                return (
                  <>
                    <Show when={part.fade}>
                      {(fade) => {
                        return (
                          <linearGradient
                            gradientUnits="userSpaceOnUse"
                            id={gradientId()}
                            x1={fade()[0]}
                            x2={fade()[2]}
                            y1={fade()[1]}
                            y2={fade()[3]}
                          >
                            <stop stop-color={currentShard().color} stop-opacity={fade()[4]} />

                            <stop offset={1} stop-color={currentShard().color} stop-opacity={fade()[5]} />
                          </linearGradient>
                        )
                      }}
                    </Show>

                    <path
                      d={part.d}
                      fill={part.stroke ? 'none' : paint()}
                      fill-rule={part.evenOdd ? 'evenodd' : undefined}
                      stroke={part.stroke ? paint() : undefined}
                      stroke-width={part.stroke}
                    />
                  </>
                )
              }}
            </For>
          </svg>
        )
      }}
    </Show>
  )
}

const styles = create({
  fallback: {
    height: 32,
    width: 32,
  },
  icon: {
    display: 'block',
    height: '100%',
    width: '100%',
  },
})
