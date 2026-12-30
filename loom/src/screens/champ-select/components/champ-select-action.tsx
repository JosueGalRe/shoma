import { Portal, Show } from '@solidjs/web'

import { Button } from '@shoma/ui/button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import type { ChampSelectActionProps } from './champ-select-screen-types'

// A panel's button, drawn in the screen's "Bottom Action" below the teams, where the Figma puts it. A second one goes
// Beside it, and what's to say of them over both, so neither moves
export function ChampSelectAction(props: ChampSelectActionProps) {
  function handleClick(event: MouseEvent) {
    if (event.currentTarget instanceof HTMLElement) {
      props.onClick(event.currentTarget)
    }
  }

  return (
    <Show when={props.slot}>
      {(slot) => {
        return (
          <Portal mount={slot()}>
            <Show
              when={props.secondary}
              fallback={
                <Button disabled={props.disabled} onClick={handleClick}>
                  {props.label}
                </Button>
              }
            >
              {(secondary) => {
                return (
                  <>
                    {/* Always there, so screen readers hear what comes into it */}
                    <p role="status" {...attrs(text.body3, styles.note, props.note?.isError && styles.error)}>
                      {props.note?.text}
                    </p>

                    <div {...attrs(styles.row)}>
                      <Button
                        disabled={secondary().disabled}
                        style={styles.button}
                        variant="secondary"
                        onClick={(event: MouseEvent) => {
                          if (event.currentTarget instanceof HTMLElement) {
                            secondary().onClick(event.currentTarget)
                          }
                        }}
                      >
                        {secondary().label}
                      </Button>

                      <Button disabled={props.disabled} style={styles.button} onClick={handleClick}>
                        {props.label}
                      </Button>
                    </div>
                  </>
                )
              }}
            </Show>
          </Portal>
        )
      }}
    </Show>
  )
}

const styles = create({
  // Without the Figma's dots: two of them on a small phone leave the label no room
  button: {
    '::after': { display: 'none' },
    '::before': { display: 'none' },
    flexBasis: 0,
    flexGrow: 1,
    minWidth: 0,
    paddingInline: 8,
  },
  error: {
    color: color.danger,
  },
  note: {
    color: color.textSecondary,
    margin: 0,
    marginBlockEnd: { ':empty': 0, default: 12 },
    textAlign: 'center',
  },
  row: {
    display: 'flex',
    gap: 8,
  },
})
