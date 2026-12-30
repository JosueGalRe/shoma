import { Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'

import { readBanSlots } from '@/features/champ-select'

import { BanRowTeam } from './ban-row-team'

import type { BanRowProps } from './champ-select-screen-types'

// Both teams' bans in one row over the grid, the team's at the left and the enemy's at the right, as the client's top
// Bar has them. It stays from planning to the lock in, so the grid never moves; the enemy's fill in once revealed
export function BanRow(props: BanRowProps) {
  const allySlots = createMemo(() => {
    return readBanSlots(props.champSelect.actions, true)
  })
  const enemySlots = createMemo(() => {
    return readBanSlots(props.champSelect.actions, false)
  })

  return (
    <Show when={allySlots().length > 0 || enemySlots().length > 0}>
      <div {...attrs(styles.row)}>
        <BanRowTeam isAlly champions={props.champSelect.champions} slots={allySlots()} />

        <BanRowTeam champions={props.champSelect.champions} isAlly={false} slots={enemySlots()} />
      </div>
    </Show>
  )
}

const styles = create({
  // 16 to the search under it, half the body's gap
  row: {
    display: 'flex',
    flexShrink: 0,
    gap: 16,
    justifyContent: 'space-between',
    marginBlockEnd: -16,
  },
})
