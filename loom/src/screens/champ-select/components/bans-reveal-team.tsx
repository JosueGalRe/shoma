import { For } from '@solidjs/web'

import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { readBanSlots } from '@/features/champ-select'
import { useTranslation } from '@/i18n'
import { getChampionName } from '@/lib/asset-resolver'

import { BannedChampion } from './banned-champion'

import type { UseChampSelectResult } from '@/features/champ-select'

interface BansRevealTeamProps {
  champSelect: UseChampSelectResult
  isAlly: boolean
}

export function BansRevealTeam(props: BansRevealTeamProps) {
  const { t } = useTranslation()

  return (
    <section {...attrs(styles.section)}>
      <h2 {...attrs(text.heading2, styles.heading, props.isAlly ? styles.ally : styles.enemy)}>
        {t(props.isAlly ? 'champSelect.yourTeamBans' : 'champSelect.enemyTeamBans')}
      </h2>

      <div {...attrs(styles.bans)}>
        <For
          each={readBanSlots(props.champSelect.actions, props.isAlly)}
          keyed={(slot) => {
            return slot.id
          }}
        >
          {(slot) => {
            const name = () => {
              const id = slot().championId

              return id ? (getChampionName(id, props.champSelect.champions) ?? '') : ''
            }

            return <BannedChampion championId={slot().championId} name={name()} />
          }}
        </For>
      </div>
    </section>
  )
}

const styles = create({
  ally: {
    color: color.textLabel,
  },
  bans: {
    display: 'flex',
    gap: 8,
    justifyContent: 'center',
  },
  enemy: {
    color: color.control,
  },
  heading: {
    margin: 0,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  // Room under the cards for the ban mark astride their edge
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingBlockEnd: 10,
  },
})
