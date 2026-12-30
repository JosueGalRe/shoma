import { Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'

import { attrs, create } from '@stylexjs/stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface GoldOrnamentProps {
  readonly children?: JSX.Element
  readonly orientation?: 'horizontal' | 'vertical'
  readonly style?: StyleXStyles
}

export function GoldOrnament(props: GoldOrnamentProps) {
  return (
    <Show
      when={props.orientation !== 'vertical'}
      fallback={
        <div aria-hidden="true" {...attrs(styles.vertical, props.style)}>
          <span {...attrs(styles.vLineTop)} />

          <svg height={18} viewBox="0 0 14 18" width={14}>
            <polygon fill="none" points="7,1 12.5,9 7,17 1.5,9" stroke="rgb(220 201 154 / 82%)" stroke-width={0.85} />

            <polygon fill="#dcc99a" points="7,5.75 9.25,9 7,12.25 4.75,9" />
          </svg>

          <span {...attrs(styles.vLineBottom)} />
        </div>
      }
    >
      <div {...attrs(styles.horizontal, props.style)}>
        <span aria-hidden="true" {...attrs(styles.hLineLeft)} />

        <svg aria-hidden="true" height={10} viewBox="0 0 12 10" width={12}>
          <polygon fill="none" points="6,1 11,5 6,9 1,5" stroke="rgb(220 201 154 / 85%)" />
        </svg>

        <Show when={props.children} keyed>
          {(label) => {
            return (
              <>
                {label}

                <svg aria-hidden="true" height={10} viewBox="0 0 12 10" width={12}>
                  <polygon fill="none" points="6,1 11,5 6,9 1,5" stroke="rgb(220 201 154 / 85%)" />
                </svg>
              </>
            )
          }}
        </Show>

        <span aria-hidden="true" {...attrs(styles.hLineRight)} />
      </div>
    </Show>
  )
}

const styles = create({
  hLineLeft: {
    backgroundImage: 'linear-gradient(90deg, rgb(220 201 154 / 0%), rgb(220 201 154 / 55%))',
    flexGrow: 1,
    height: 1,
    maxWidth: 120,
  },
  hLineRight: {
    backgroundImage: 'linear-gradient(90deg, rgb(220 201 154 / 55%), rgb(220 201 154 / 0%))',
    flexGrow: 1,
    height: 1,
    maxWidth: 120,
  },
  horizontal: {
    alignItems: 'center',
    display: 'flex',
    gap: 12,
    justifyContent: 'center',
    width: '100%',
  },
  vLineBottom: {
    backgroundImage: 'linear-gradient(180deg, rgb(220 201 154 / 55%), rgb(220 201 154 / 2%))',
    flexGrow: 1,
    width: 1,
  },
  vLineTop: {
    backgroundImage: 'linear-gradient(180deg, rgb(220 201 154 / 2%), rgb(220 201 154 / 55%))',
    flexGrow: 1,
    width: 1,
  },
  vertical: {
    alignItems: 'center',
    alignSelf: 'stretch',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    justifyContent: 'center',
    width: 16,
  },
})
