import { For } from '@solidjs/web'

import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'
import { getChampionName } from '@/lib/asset-resolver'

import { BanRowSlot } from './ban-row-slot'

import type { ChampionSummary } from '@/core/http/ddragon'
import type { BanSlot } from '@/features/champ-select'

interface BanRowTeamProps {
  champions: ChampionSummary[]
  isAlly: boolean
  slots: readonly BanSlot[]
}

export function BanRowTeam(props: BanRowTeamProps) {
  const { t } = useTranslation()

  return (
    <div
      aria-label={t(props.isAlly ? 'champSelect.yourTeamBans' : 'champSelect.enemyTeamBans')}
      role="group"
      {...attrs(styles.team)}
    >
      <For
        each={props.slots}
        keyed={(slot) => {
          return slot.id
        }}
      >
        {(slot) => {
          const name = () => {
            const id = slot().championId

            return id ? (getChampionName(id, props.champions) ?? '') : ''
          }

          return <BanRowSlot championId={slot().championId} isAlly={props.isAlly} isPending={slot().isPending} name={name()} />
        }}
      </For>
    </div>
  )
}

const styles = create({
  team: {
    display: 'flex',
    gap: 4,
    minWidth: 0,
  },
})
