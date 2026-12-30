import { For } from '@solidjs/web'

import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { readBanSlots } from '@/features/champ-select'
import { useTranslation } from '@/i18n'
import { getChampionName } from '@/lib/asset-resolver'

import { BannedChampion } from './banned-champion'

import type { BansRevealProps } from './champ-select-screen-types'
import type { UseChampSelectResult } from '@/features/champ-select'

function BansRevealTeam(props: { champSelect: UseChampSelectResult; isAlly: boolean }) {
  const { t } = useTranslation()

  return (
    <section {...attrs(styles.section)}>
      <h2 {...attrs(text.heading2, styles.heading, props.isAlly ? styles.ally : styles.enemy)}>
        {t(props.isAlly ? 'champSelect.yourTeamBans' : 'champSelect.enemyTeamBans')}
      </h2>

      <div {...attrs(styles.bans)}>
        <For each={readBanSlots(props.champSelect.actions, props.isAlly)}>
          {(slot) => {
            return (
              <BannedChampion
                championId={slot.championId}
                name={slot.championId ? (getChampionName(slot.championId, props.champSelect.champions) ?? '') : ''}
              />
            )
          }}
        </For>
      </div>
    </section>
  )
}

// Figma "Bans locked in": both teams' bans over the grid for the few seconds the client reveals them, a row each, so
// They fit any phone without a scroll
export function BansReveal(props: BansRevealProps) {
  return (
    <ScrollArea contentStyle={styles.content} style={styles.scroll}>
      <BansRevealTeam isAlly champSelect={props.champSelect} />

      <BansRevealTeam champSelect={props.champSelect} isAlly={false} />
    </ScrollArea>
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
  // Centered in the room the grid leaves
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 32,
    justifyContent: 'center',
    minHeight: '100%',
    paddingBlock: 16,
    paddingInline: 24,
  },
  enemy: {
    color: color.control,
  },
  heading: {
    margin: 0,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  scroll: {
    flexGrow: 1,
  },
  // Room under the cards for the ban mark astride their edge
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingBlockEnd: 10,
  },
})
