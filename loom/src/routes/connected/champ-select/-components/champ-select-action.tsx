import type { MouseEvent } from 'react'

import { Button } from '@shoma/ui/button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { createPortal } from 'react-dom'

import type { ChampSelectActionProps } from './champ-select-screen-types'

// A panel's button, drawn in the screen's "Bottom Action" below the teams, where the Figma puts it. A second one goes
// Beside it, and what's to say of them over both, so neither moves
export function ChampSelectAction({ disabled, label, note, onClick, secondary, slot }: ChampSelectActionProps) {
  function handleClick({ currentTarget }: MouseEvent<HTMLElement>) {
    onClick(currentTarget)
  }

  if (!slot) {
    return null
  }

  if (!secondary) {
    return createPortal(
      <Button disabled={disabled} onClick={handleClick}>
        {label}
      </Button>,
      slot,
    )
  }

  return createPortal(
    <>
      {/* Always there, so screen readers hear what comes into it */}
      <p role="status" {...props(text.body3, styles.note, note?.isError && styles.error)}>
        {note?.text}
      </p>

      <div {...props(styles.row)}>
        <Button
          disabled={secondary.disabled}
          style={styles.button}
          variant="secondary"
          onClick={({ currentTarget }) => {
            secondary.onClick(currentTarget)
          }}
        >
          {secondary.label}
        </Button>

        <Button disabled={disabled} style={styles.button} onClick={handleClick}>
          {label}
        </Button>
      </div>
    </>,
    slot,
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
