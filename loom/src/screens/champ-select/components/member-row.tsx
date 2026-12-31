import { Show } from '@solidjs/web'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { readRole } from '@/core/lcu/parsers/lobby'
import { ROLE_LABELS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'

import { readChampion } from './champ-select-screen-utils'
import { MemberCircle } from './member-circle'

import type { ChampSelectTrade } from '@/core/lcu/parsers/champ-select'
import type { ChampSelectAction, ChampSelectMember, UseChampSelectResult } from '@/features/champ-select'

interface MemberRowProps {
  actingActions: ReadonlyMap<number, ChampSelectAction>
  champSelect: UseChampSelectResult
  isEnemy: boolean
  member: ChampSelectMember
  onTrade: (trade: ChampSelectTrade) => void
}

export function MemberRow(props: MemberRowProps) {
  const { t } = useTranslation()
  const role = () => {
    return readRole(props.member.assignedPosition?.toUpperCase())
  }
  const champion = () => {
    const id = readChampion(props.member)

    return (
      props.champSelect.champions.find((each) => {
        return each.id === id
      })?.name ?? ''
    )
  }
  const label = () => {
    const currentRole = role()

    return currentRole === 'UNSELECTED' ? champion() : t(ROLE_LABELS[currentRole])
  }
  const trade = () => {
    return props.champSelect.trades.find(({ cellId, state }) => {
      return cellId === props.member.cellId && (state === 'AVAILABLE' || state === 'SENT')
    })
  }

  return (
    <li {...attrs(styles.row)}>
      <MemberCircle actingActions={props.actingActions} isEnemy={props.isEnemy} isStacked={false} member={props.member} />

      <span {...attrs(text.body3, styles.names)}>
        <Show when={label()}>
          {(currentLabel) => {
            return <span {...attrs(styles.name, styles.position)}>{currentLabel()}</span>
          }}
        </Show>

        <span {...attrs(styles.name)}>{props.member.gameName || t('champSelect.hiddenSummoner')}</span>
      </span>

      <Show when={trade()}>
        {(currentTrade) => {
          return (
            <IconButton
              aria-label={t(currentTrade().state === 'SENT' ? 'champSelect.trade.cancel' : 'champSelect.trade.ask', {
                champion: champion(),
              })}
              style={styles.trade}
              variant={currentTrade().state === 'SENT' ? 'filled' : 'default'}
              onClick={() => {
                props.onTrade(currentTrade())
              }}
            >
              <Icon name="switch" />
            </IconButton>
          )
        }}
      </Show>
    </li>
  )
}

const styles = create({
  name: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // Takes the row's room, so the trade buttons line up at the column's edge
  names: {
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minWidth: 0,
  },
  position: {
    textTransform: 'uppercase',
  },
  row: {
    alignItems: 'center',
    display: 'flex',
    gap: 4,
  },
  trade: {
    flexShrink: 0,
  },
})
