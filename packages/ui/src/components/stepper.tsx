import { For } from '@solidjs/web'
import { createMemo, omit } from 'solid-js'

import { Progress } from '@kobalte/core/progress'
import { attrs, create } from '@stylexjs/stylex'

import { color } from '../tokens/color.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface StepperProps {
  'aria-label': string
  // Read instead of the number, e.g. "Paso 1 de 3"
  'aria-valuetext'?: string
  // 1-based
  step: number
  steps?: number
  style?: StyleXStyles
}

// Figma "Stepper": the create-lobby flow's progress, one 4px segment per step, lit in mana-500 up to the current one
export function Stepper(props: StepperProps) {
  const rest = omit(props, 'aria-valuetext', 'step', 'steps', 'style')

  const steps = () => {
    return props.steps ?? 3
  }
  const indices = createMemo(() => {
    return Array.from({ length: steps() }, (_, index) => {
      return index
    })
  })

  return (
    <Progress
      {...rest}
      getValueLabel={
        props['aria-valuetext']
          ? () => {
              return props['aria-valuetext'] ?? ''
            }
          : undefined
      }
      maxValue={steps()}
      minValue={0}
      value={props.step}
      {...attrs(styles.root, props.style)}
    >
      <For each={indices()}>
        {(index) => {
          return <span {...attrs(styles.segment, index < props.step && styles.done)} />
        }}
      </For>
    </Progress>
  )
}

const styles = create({
  done: {
    backgroundColor: color.primary,
  },
  root: {
    display: 'flex',
    gap: 8,
    width: '100%',
  },
  segment: {
    backgroundColor: color.stepTodo,
    flexGrow: 1,
    height: 4,
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'background-color',
    transitionTimingFunction: 'ease-out',
  },
})
