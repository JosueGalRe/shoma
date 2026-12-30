import { For, Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'

import { readBanSlots } from '@/features/champ-select'
import { useTranslation } from '@/i18n'
import { getChampionName } from '@/lib/asset-resolver'

import { BanRowSlot } from './ban-row-slot'

import type { BanRowProps } from './champ-select-screen-types'
import type { ChampionSummary } from '@/core/http/ddragon'
import type { BanSlot } from '@/features/champ-select'

function BanRowTeam(props: { champions: ChampionSummary[]; isAlly: boolean; slots: readonly BanSlot[] }) {
  const { t } = useTranslation()

  return (
    <div
      aria-label={t(props.isAlly ? 'champSelect.yourTeamBans' : 'champSelect.enemyTeamBans')}
      role="group"
      {...attrs(styles.team)}
    >
      <For each={props.slots}>
        {(slot) => {
          return (
            <BanRowSlot
              championId={slot.championId}
              isAlly={props.isAlly}
              isPending={slot.isPending}
              name={slot.championId ? (getChampionName(slot.championId, props.champions) ?? '') : ''}
            />
          )
        }}
      </For>
    </div>
  )
}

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
  team: {
    display: 'flex',
    gap: 4,
    minWidth: 0,
  },
})
